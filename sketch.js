// You give me Butterflies — v4 (시뮬레이터 v2 구조)
// 흐름: 나비 만들기(처음 한 번) → 내 꽃밭 → 편지 → 친구 고르기(+한마디) → 손으로 나비 만들어 보내기
//       꽃밭에 날아온 나비를 누르면 → 손바닥을 펴서 그 사람의 나비를 전부 받기 → 양쪽 꽃밭에 꽃
//
// 키보드 (테스트용)
//   H : 디버그 표시     N : 이 기기만 하루 뒤로 (주소 뒤 ?day=1 도 같음)     U : 손 올리기 대신 (날려 보내기)
// 주소 뒤 ?reset : 이 기기의 사용자 정보를 지우고 처음부터

const VERSION = "v6"; // 고칠 때마다 숫자를 올리고, index.html의 ?v= 숫자도 같이 올리기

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
  RECEIVE_HOLD: 700,    // 받을 때 손바닥을 펴고 있어야 하는 시간
  ALL_RECEIVE_PEOPLE: 10, // 보낸 사람이 이보다 많으면 "나비 전체 받기"
  DAY_START_HOUR: 4     // 새벽 4시에 날짜가 바뀜
};

const SHAPES = ["둥근", "뾰족", "하트", "제비꼬리", "잎사귀"];
const COLORS = [330, 12, 42, 95, 160, 198, 228, 272];
const ANTS = ["동글", "돌돌", "짧은"];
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

let scrollX = 0, stickRight = true, overview = false;
let drag = null;
let bornAt = {}, gardenReady = false;
let tip = null, hitFlowers = [], hitButterflies = [];

// ───────── 시작 ─────────
async function setup() {
  createCanvas(windowWidth, windowHeight);
  ctx = drawingContext;
  // 나비 미리보기 캔버스 (p5 캔버스가 만들어진 뒤에 따로 붙임)
  const pv = document.createElement("canvas"); pv.id = "pv"; document.getElementById("pvBox").appendChild(pv);
  bindUI();
  initFirebase();
  if (new URLSearchParams(location.search).has("reset")) { try { localStorage.removeItem("ygmb_me"); } catch (e) {} }
  me = loadMe();
  if (me && me.d) enterGarden(); else showMake();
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
const designOf = (id) => (users[id] && users[id].d) || { shape: 0, color: 0, ant: 0 };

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
function loadMe() { try { return JSON.parse(localStorage.getItem("ygmb_me") || "null"); } catch (e) { return null; } }
function saveMe() { try { localStorage.setItem("ygmb_me", JSON.stringify(me)); } catch (e) {} }

// ───────── 화면 ─────────
function show(id, on) { document.getElementById(id).classList.toggle("show", on); }
function isShown(id) { return document.getElementById(id).classList.contains("show"); }
function setButtons() {
  const g = mode === "garden";
  document.getElementById("mail").style.display = g ? "flex" : "none";
  document.getElementById("ov").style.display = g ? "block" : "none";
  document.getElementById("back").style.display = mode === "send" || mode === "recv" ? "block" : "none";
  if (!g) document.getElementById("allb").style.display = "none";
}

const draft = { shape: 0, color: 0, ant: 0 };
function showMake() {
  mode = "make";
  document.getElementById("nameInput").value = (me && me.name) || ""; // 예전 이름이 있으면 채워두고, 고칠 수 있게
  draft.shape = rnd(SHAPES.length); draft.color = rnd(COLORS.length); draft.ant = rnd(ANTS.length);
  renderMake(); show("make", true); setButtons();
}
function renderMake() {
  document.getElementById("cShape").innerHTML = SHAPES.map((n, i) => `<button data-k="shape" data-v="${i}" aria-pressed="${draft.shape === i}">${n}</button>`).join("");
  document.getElementById("cColor").innerHTML = COLORS.map((h, i) => `<button class="sw" data-k="color" data-v="${i}" aria-pressed="${draft.color === i}" aria-label="색 ${i + 1}" style="background:hsl(${h},85%,64%)"></button>`).join("");
  document.getElementById("cAnt").innerHTML = ANTS.map((n, i) => `<button data-k="ant" data-v="${i}" aria-pressed="${draft.ant === i}">${n}</button>`).join("");
}
function finishMake() {
  const name = document.getElementById("nameInput").value.trim();
  if (!name) { toast("이름을 써주세요"); return; }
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
  recv = { groups, all: from === "*", list: groups.flatMap((g) => g.list.map((b) => ({ b, from: g.from }))), phase: "wait", t0: millis(), openSince: 0, done: false };
  tip = null; mode = "recv"; startCamera(); setButtons();
}

function bindUI() {
  const $ = (id) => document.getElementById(id);
  $("make").addEventListener("click", (e) => { const b = e.target.closest("button[data-k]"); if (b) { draft[b.dataset.k] = +b.dataset.v; renderMake(); } });
  $("rand").onclick = () => { draft.shape = rnd(SHAPES.length); draft.color = rnd(COLORS.length); draft.ant = rnd(ANTS.length); renderMake(); };
  $("makeOk").onclick = finishMake;
  $("mail").onclick = openPicker;
  $("pickCancel").onclick = () => show("picker", false);
  $("pickList").addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (b && !b.disabled) { pickTo = b.dataset.id; renderPicker(); } });
  $("msgOn").onchange = (e) => { $("msgInput").style.display = e.target.checked ? "block" : "none"; if (e.target.checked) $("msgInput").focus(); };
  $("pickGo").onclick = startSend;
  $("back").onclick = enterGarden;
  $("allb").onclick = () => startRecv("*");
  $("ov").onclick = () => { overview = !overview; $("ov").setAttribute("aria-pressed", overview); tip = null; stickRight = true; };

  const onUI = (e) => e.target.closest && e.target.closest("button, input, .overlay");
  document.addEventListener("pointerdown", (e) => { if (onUI(e) || mode !== "garden") return; drag = { x0: e.clientX, s0: scrollX, moved: false }; });
  document.addEventListener("pointermove", (e) => {
    if (mode !== "garden") return;
    if (drag) {
      const dx = e.clientX - drag.x0;
      if (Math.abs(dx) > 8) drag.moved = true;
      if (drag.moved && !overview) { scrollX = drag.s0 - dx; tip = null; }
    } else if (e.pointerType === "mouse" && !onUI(e)) hover(e.clientX, e.clientY);
  });
  document.addEventListener("pointerup", (e) => { if (drag && !drag.moved && !onUI(e)) tap(e.clientX, e.clientY); drag = null; });
  window.addEventListener("wheel", (e) => { if (mode === "garden" && !overview) { scrollX += e.deltaX || e.deltaY; tip = null; } }, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (document.activeElement && document.activeElement.tagName === "INPUT") return;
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
  if (hands.length) {
    const raw = toScreen(hands[0]).keypoints;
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
const COLW = 58, ROWS = 3, ROW_ORDER = [1, 2, 0];
function drawGarden(W, H) {
  const k = Math.min(W, H) / 420, gy = H * 0.64;
  const list = myFlowers();
  if (loaded.f && !gardenReady) { list.forEach((f) => (bornAt[f.key] = -1e9)); gardenReady = true; }
  const cols = Math.ceil(list.length / ROWS);
  const worldW = Math.max(W, 60 * k + cols * COLW * k + 90);
  const maxS = Math.max(0, worldW - W);
  if (overview) scrollX = 0;
  else { if (stickRight && !drag) scrollX = maxS; scrollX = Math.max(0, Math.min(maxS, scrollX)); if (drag) stickRight = scrollX >= maxS - 2; }

  // 하늘 + 땅 3겹 (가로 스크롤에 맞춰 천천히 움직임)
  ctx.fillStyle = "rgba(255,255,255,.05)";
  for (let i = 0; i < 90; i++) ctx.fillRect(((i * 97 - scrollX * 0.3) % W + W) % W, (i * 53) % Math.max(gy - 40, 1), 1.5, 1.5);
  [["#132823", gy, 0.6], ["#17302a", gy + H * 0.1, 0.8], ["#1c3830", gy + H * 0.2, 1]].forEach(([c, y0, par], bi) => {
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(0, y0);
    for (let x = 0; x <= W + 20; x += 20) { const wx = x + scrollX * par; ctx.lineTo(x, y0 + Math.sin(wx * 0.018 + bi * 2) * 5); }
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  });

  // 꽃
  hitFlowers = [];
  const items = list.map((f, i) => {
    let x, y, sc, row;
    if (overview) {
      const n = list.length, c = Math.max(1, Math.ceil(Math.sqrt(n * (W / (H * 0.62))))), r = Math.ceil(n / c);
      const cw = (W - 40) / c, rh = (H * 0.62) / r;
      x = 20 + cw * (i % c) + cw / 2; y = H * 0.3 + rh * (Math.floor(i / c) + 1) - 4; sc = Math.min(1, cw / 70, rh / 95) * k; row = 1;
    } else {
      const col = Math.floor(i / ROWS); row = ROW_ORDER[i % ROWS];
      x = 50 * k + col * COLW * k + (row === 1 ? COLW * k * 0.5 : row === 0 ? COLW * k * 0.25 : 0) - scrollX;
      y = gy + 10 + row * H * 0.1 + ((i * 37) % 3 - 1) * 3; sc = k * [0.78, 0.9, 1.02][row];
    }
    return { f, x, y, sc, row };
  });
  items.sort((a, b) => a.row - b.row).forEach(({ f, x, y, sc, row }) => {
    if (x < -80 || x > W + 80) return;
    if (!(f.key in bornAt)) bornAt[f.key] = millis();
    const g = ease(cl((millis() - bornAt[f.key]) / 900, 0, 1));
    ctx.save(); if (row === 0) ctx.globalAlpha = 0.85;
    drawFlower(x, y, f, sc * g, f.glow && f.from === me.id);
    ctx.restore();
    hitFlowers.push({ x, y: y - stemFor(f.bs.length) * sc, r: 26 * sc + 8, f });
  });

  // 제목
  ctx.fillStyle = "#e8efe9"; ctx.textAlign = "left"; ctx.font = "26px 'Gowun Dodum','Noto Sans KR',sans-serif";
  ctx.fillText(me.name + "의 꽃밭", 22, 46);
  ctx.font = "13px 'Noto Sans KR',sans-serif"; ctx.fillStyle = "#9db0a8"; ctx.fillText(dayLabel(), 22, 68);
  if (!overview && scrollX > 4) { ctx.fillStyle = "rgba(255,255,255,.45)"; ctx.font = "12px 'Noto Sans KR'"; ctx.fillText("‹ 지난 꽃", 14, gy - 8); }

  // 날아온 나비 (받지 않은 나비 전부)
  const groups = pendingGroups();
  const all = groups.flatMap((g) => g.list.map((b) => ({ b, from: g.from })));
  hitButterflies = [];
  const T = millis() * 0.001;
  const size = (all.length > 20 ? 18 : all.length > 8 ? 22 : 30) * k + 4;
  all.forEach((e, i) => {
    const ph = i * 2.39 + hashSeed(e.b.key);
    const q = flyAt(ph, T, W / 2, H * 0.36, W * 0.4, H * 0.16);
    drawButterfly(q.x, q.y, size, designOf(e.from), e.b.sat, flutter(ph, T), 1, q.rot);
    hitButterflies.push({ x: q.x, y: q.y, r: Math.max(size * 1.3, 34), from: e.from });
  });
  document.getElementById("allb").style.display = groups.length > CFG.ALL_RECEIVE_PEOPLE ? "block" : "none";

  ctx.textAlign = "center"; ctx.font = "14px 'Noto Sans KR',sans-serif"; ctx.fillStyle = "rgba(255,255,255,.6)";
  if (all.length) ctx.fillText("나비를 누르면 그 사람이 보낸 나비를 받아요", W / 2, 100);
  else if (!list.length) ctx.fillText("아직 핀 꽃이 없어요. 편지 아이콘을 눌러 나비를 보내보세요", W / 2, gy + H * 0.15);

  if (tip) drawTip(tip, W);
}

function drawTip(h, W) {
  const f = h.f;
  const msgs = f.bs.filter((b) => b.msg).map((b) => `“${b.msg}”`);
  const lines = [`${nameOf(f.from)} → ${nameOf(f.to)} · 나비 ${f.bs.length}마리`, "보낸 날: " + fmtList(f.bs.map((b) => b.date)), "받은 날: " + String(f.recvDate).split("-").join(".")];
  if (msgs.length) lines.push(msgs.join(" "));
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
      drawButterfly(p.x, p.y - 24 * k, 44 * k * (0.6 + 0.4 * g), d, s.sat, rest(0, millis() * 0.001), g);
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
      const fl = open < 1 ? lp(0.26, 0.95, ease(open)) : 0.3 + 0.7 * Math.abs(Math.sin((t - 650) * 0.012));
      const up = Math.max(0, (f - 0.25) / 0.75);
      drawButterfly(p.x + Math.sin(f * 9) * 22 * up, lp(p.y - 24 * k, -90, 1 - (1 - up) ** 2), 44 * k, d, s.sat, fl, 1, Math.sin(f * 9) * 0.25 * up);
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

  if (r.phase === "wait") {
    r.list.slice(0, 14).forEach((e, i) => {
      const q = flyAt(i * 1.7, T, W / 2, H * 0.26, W * 0.3, 30);
      drawButterfly(q.x, q.y, sz, designOf(e.from), e.b.sat, flutter(i * 1.7, T), 1, q.rot);
    });
    if (hand && gesture === "open") { if (!r.openSince) r.openSince = millis(); if (millis() - r.openSince > CFG.RECEIVE_HOLD) { r.phase = "land"; r.t0 = millis(); } }
    else r.openSince = 0;
    guide("손바닥을 펴서 내밀어 주세요");
    return;
  }

  const t = millis() - r.t0, palm = (hand && palmCenter(hand)) || r.lastPalm || { x: W / 2, y: H * 0.6 };
  r.lastPalm = palm;
  const gap = n > 8 ? 160 : 420;
  r.list.forEach((e, i) => {
    const f = cl((t - i * gap) / 1000, 0, 1); if (f <= 0) return;
    const ring = Math.floor(i / 7), a = n === 1 ? 0 : -1 + 2 * ((i % 7) / Math.max(1, Math.min(n, 7) - 1));
    const to = { x: palm.x + Math.sin(a) * (50 + ring * 6) * k, y: palm.y - (30 + ring * 26) * k - Math.cos(a) * 20 * k };
    const fr = wander(i * 1.7, r.t0 * 0.001, W / 2, H * 0.26, W * 0.3, 30), ee = ease(f);
    drawButterfly(lp(fr.x, to.x, ee), lp(fr.y, to.y, ee), sz, designOf(e.from), e.b.sat, f < 1 ? flutter(i, T) * (1 - ee) + 0.26 * ee : rest(i, T));
  });
  const doneAt = (n - 1) * gap + 1000;
  const msgs = r.list.filter((e) => e.b.msg).map((e) => (one ? "" : nameOf(e.from) + " ") + `“${e.b.msg}”`);
  if (t > doneAt) {
    guide(one ? `${nameOf(r.groups[0].from)}의 나비 ${n}마리가 내려앉았어요` : `${r.groups.length}명의 나비 ${n}마리가 내려앉았어요`);
    if (msgs.length) { ctx.font = "19px 'Gowun Dodum','Noto Sans KR'"; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; msgs.slice(0, 4).forEach((m, i) => ctx.fillText(m, W / 2, 96 + i * 26)); }
  } else guide("나비가 내려앉고 있어요");
  if (t > doneAt + 1800 + Math.min(msgs.length, 4) * 300 && !r.done) {
    r.done = true;
    writeReceive(r.groups).then(() => { toast(r.all ? `꽃 ${r.groups.length}송이가 피었어요` : `${nameOf(r.groups[0].from)}의 꽃이 피었어요`); setTimeout(enterGarden, 300); })
      .catch((e) => { console.error(e); toast("받지 못했어요. 인터넷을 확인해주세요"); enterGarden(); });
  }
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
    default: p.ellipse(0.56, -0.26, 0.6, 0.21, -0.45, 0, Math.PI * 2);
  }
  return p;
}
function lowerPath(shape) {
  const p = new Path2D();
  switch (shape) {
    case 0: p.ellipse(0.38, 0.35, 0.34, 0.27, 0.4, 0, Math.PI * 2); break;
    case 1: p.moveTo(0, 0.05); p.quadraticCurveTo(0.62, 0.12, 0.7, 0.62); p.quadraticCurveTo(0.3, 0.52, 0, 0.14); p.closePath(); break;
    case 2: p.ellipse(0.34, 0.32, 0.27, 0.23, 0.5, 0, Math.PI * 2); break;
    case 3: p.moveTo(0, 0.05); p.bezierCurveTo(0.5, 0.08, 0.62, 0.42, 0.46, 0.5); p.lineTo(0.58, 0.98); p.lineTo(0.37, 0.56); p.bezierCurveTo(0.2, 0.52, 0.05, 0.3, 0, 0.13); p.closePath(); break;
    default: p.ellipse(0.4, 0.3, 0.42, 0.16, 0.7, 0, Math.PI * 2);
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
    c.fillStyle = hsl(h, sat, 64); c.fill(UP[d.shape]); c.stroke(UP[d.shape]);
    c.fillStyle = hsl(h, sat * 0.9, 55); c.fill(LOW[d.shape]); c.stroke(LOW[d.shape]);
    c.restore();
  }
  c.fillStyle = "#1d2a26"; c.beginPath(); c.ellipse(0, 0, size * 0.07, size * 0.4, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = hsl(h, sat, 30); c.fillStyle = hsl(h, sat, 30); c.lineWidth = Math.max(1.5, size * 0.035);
  for (const s of [-1, 1]) {
    c.beginPath(); c.moveTo(0, -size * 0.36);
    if (d.ant === 0) { c.lineTo(s * size * 0.22, -size * 0.72); c.stroke(); c.beginPath(); c.arc(s * size * 0.22, -size * 0.72, size * 0.05, 0, 7); c.fill(); }
    else if (d.ant === 1) { c.quadraticCurveTo(s * size * 0.05, -size * 0.75, s * size * 0.25, -size * 0.7); c.stroke(); c.beginPath(); c.arc(s * size * 0.2, -size * 0.7, size * 0.05, 0, Math.PI * 1.5); c.stroke(); }
    else { c.lineTo(s * size * 0.14, -size * 0.55); c.stroke(); c.beginPath(); c.ellipse(s * size * 0.15, -size * 0.58, size * 0.035, size * 0.07, s * 0.4, 0, 7); c.fill(); }
  }
  c.restore();
}
function flutter(seed, T) { const g = Math.sin(T * 0.45 + seed * 1.7); return g > 0.72 ? 0.82 + 0.06 * Math.sin(T * 3 + seed) : 0.28 + 0.72 * Math.abs(Math.sin(T * 2.6 + seed)); }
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

// 꽃: 1마리 = 키 작은 꽃(꽃잎 3), 2~3 = 3장, 4~7 = 4장, 8~10 = 5장, 11+ = 6장
function petalsFor(n) { return n <= 3 ? 3 : n <= 7 ? 4 : n <= 10 ? 5 : 6; }
function stemFor(n) { return n <= 1 ? 30 : n <= 3 ? 54 : n <= 7 ? 62 : n <= 10 ? 70 : 78; }
function drawFlower(x, gy, f, s, glow, c = ctx) {
  paths();
  const d = designOf(f.from), h = COLORS[d.color], n = f.bs.length, kk = petalsFor(n);
  const top = { x, y: gy - stemFor(n) * s };
  c.save();
  if (glow) {
    const p = 0.5 + 0.5 * Math.sin(millis() * 0.0012), R = (52 + p * 8) * s; // 무드등처럼 천천히
    const g = c.createRadialGradient(top.x, top.y, 0, top.x, top.y, Math.max(R, 1));
    g.addColorStop(0, hsl(h, 90, 80, 0.5 + p * 0.15)); g.addColorStop(0.35, hsl(h, 85, 70, 0.2 + p * 0.08)); g.addColorStop(1, hsl(h, 80, 60, 0));
    c.save(); c.globalCompositeOperation = "lighter"; c.fillStyle = g; c.beginPath(); c.arc(top.x, top.y, R, 0, 7); c.fill(); c.restore();
  }
  c.strokeStyle = hsl(130, 30, 42); c.lineWidth = 2.5 * s;
  c.beginPath(); c.moveTo(x, gy); c.quadraticCurveTo(x - 5 * s, gy - stemFor(n) * 0.5 * s, top.x, top.y); c.stroke();
  c.fillStyle = hsl(130, 32, 40); c.beginPath(); c.ellipse(x - 8 * s, gy - stemFor(n) * 0.38 * s, 8 * s, 3.6 * s, 0.6, 0, 7); c.fill();
  c.translate(top.x, top.y);
  const ps = (n <= 1 ? 17 : 24 + Math.min(kk - 3, 3) * 1.5) * s;
  if (ps > 0.5) for (let i = 0; i < kk; i++) {
    const b = f.bs[Math.floor(i * n / kk)] || f.bs[0];
    c.save(); c.rotate(-Math.PI / 2 + i * Math.PI * 2 / kk + 0.54); c.scale(ps, ps);
    c.fillStyle = hsl(h, b.sat, 64); c.strokeStyle = hsl(h, b.sat, 32); c.lineWidth = 1.6 / ps;
    c.fill(UP[d.shape]); c.stroke(UP[d.shape]); c.restore();
  }
  c.fillStyle = hsl(h, 40, 22); c.beginPath(); c.arc(0, 0, (n <= 1 ? 3.5 : 4.5) * s, 0, 7); c.fill();
  c.restore();
}

// 애벌레: 검지 끝(8) → 마디(7) → 마디(6) → 뿌리(5) → 손바닥 안쪽, 관절을 따라 손가락에 붙어서 꾸물꾸물
// (자벌레처럼: 머리가 나가면 꼬리가 따라오면서 몸 가운데가 볼록 솟음)
function caterPath(hand) {
  const kp = hand.keypoints, pc = palmCenter(hand);
  const pts = [kp[8], kp[7], kp[6], kp[5], { x: lp(kp[5].x, pc.x, 0.6), y: lp(kp[5].y, pc.y, 0.6) }];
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
  const travel = Math.max(0, total - body * 0.3);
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
  const pulse = 1 + Math.sin(millis() * (0.0011 + t * 0.0005)) * 0.07 * (0.4 + t); // 무드등처럼 천천히 (약 5초 주기)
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
function drawMakePreview() {
  const cv = document.getElementById("pv"); if (!cv) return;
  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = r.width, H = r.height, s = Math.min(W, H);
  c.fillStyle = "#0f1c18"; c.fillRect(0, 0, W, H);
  const saved = users.__draft; users.__draft = { d: draft };
  drawButterfly(W / 2, H * 0.34, s * 0.2, draft, 90, flutter(0, millis() * 0.001), 1, 0, c);
  c.fillStyle = "rgba(255,255,255,.45)"; c.font = "12px 'Noto Sans KR'"; c.textAlign = "center";
  c.fillText("이 나비 4마리를 받으면 피는 꽃", W / 2, H * 0.6);
  drawFlower(W / 2, H * 0.95, { from: "__draft", bs: [{ sat: 95 }, { sat: 70 }, { sat: 85 }, { sat: 80 }] }, s / 300, false, c);
  if (saved) users.__draft = saved; else delete users.__draft;
}

// ───────── 화면 도구 ─────────
function drawVideo() {
  if (!video) return;
  const v = videoRect();
  ctx.save(); ctx.globalAlpha = 0.55; image(video, v.x, v.y, v.w, v.h); ctx.restore();
}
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
function eulReul(w) { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? "을" : "를"; }
function escapeHTML(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
