import {
  Vector3, TorusGeometry, WebGLRenderer, WebGLRenderTarget, Scene, PerspectiveCamera, Group, Mesh,
  BoxGeometry, CylinderGeometry, MeshLambertMaterial, MeshBasicMaterial,
  AmbientLight, DirectionalLight, Color, UnsignedByteType, RGBAFormat, LinearFilter
} from "three";
import { animate, inView, stagger, hover, press } from "motion";
import { mount } from "ascii.rest";
import * as hourglass from "ascii.rest/pieces/hourglass";

const EASE = [0.22, 1, 0.36, 1];
const SPRING = { type: "spring", stiffness: 260, damping: 30 };
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const fmt = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toString().replace(".", ",");

/* ───────── данные из задания ───────── */
const P = [
  { n: "июнь", w: 92, h: 9 },
  { n: "июль", w: 127, h: 14 },
  { n: "август", w: 176, h: 18 },
];
const BASE_H = 48, BASE_W = 176, CAP = 7, LAUNCH = 420;
// 64% контактов с 18:30 до 22:30, 36% в остальные 20 часов; внутри каждой полосы поровну
const SHARE = Array.from({ length: 24 }, (_, h) => {
  const ev = Math.max(0, Math.min(h + 1, 22.5) - Math.max(h, 18.5));
  return ev * 0.64 / 4 + (1 - ev) * 0.36 / 20;
});
const state = { per: 2, fun: "warm", n: 9, launch: false };

/* ───────── ASCII-рендер сцены three.js ─────────
   Сцена рисуется в маленькую текстуру, каждый пиксель становится символом.
   Цвет пикселя решает роль символа: янтарь, красный, зелёный или нейтральный. */
const RAMP = " .,:;-=+*%#@";
const INK = { gray: [238, 240, 245], amber: [240, 160, 75], red: [229, 72, 77], green: [76, 195, 138] };

function asciiStage(canvas, build, opts = {}) {
  let gl;
  try { gl = new WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: false }); }
  catch (e) { canvas.closest("[data-stage]")?.classList.add("no-webgl"); return null; }
  const scene = new Scene();
  scene.background = new Color(0x000000);
  const camera = new PerspectiveCamera(opts.fov || 35, 1, 0.1, 200);
  scene.add(new AmbientLight(0xffffff, 0.75));
  const key = new DirectionalLight(0xffffff, 2.2); key.position.set(6, 10, 8); scene.add(key);
  const rim = new DirectionalLight(0xffffff, 0.5); rim.position.set(-8, 4, -6); scene.add(rim);
  const api = build(scene, camera);
  const ctx = canvas.getContext("2d");
  let cols = 0, rows = 0, cw = 0, ch = 0, rt = null, buf = null, visible = true, last = 0;

  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    const fs = (r.width < 520 ? 7 : opts.font || 9) * dpr;
    ctx.font = `500 ${fs}px "IBM Plex Mono", ui-monospace, monospace`;
    cw = ctx.measureText("M").width; ch = fs * 1.18;
    cols = Math.max(20, Math.floor(canvas.width / cw)); rows = Math.max(10, Math.floor(canvas.height / ch));
    rt?.dispose();
    rt = new WebGLRenderTarget(cols, rows, { type: UnsignedByteType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter });
    buf = new Uint8Array(cols * rows * 4);
    camera.aspect = (cols * cw) / (rows * ch);
    if (opts.fit) { const vf = 2 * Math.atan(Math.tan((opts.fit.fov * Math.PI) / 360) / Math.min(1, camera.aspect / opts.fit.aspect)); camera.fov = (vf * 180) / Math.PI; }
    camera.updateProjectionMatrix();
    ctx.textBaseline = "top";
    draw(performance.now(), true);
  }

  function draw(t, force) {
    if (!force && (!visible || t - last < 33)) return;
    const dt = Math.min(0.1, (t - (last || t)) / 1000); last = t;
    api.tick?.(dt, t / 1000);
    gl.setRenderTarget(rt); gl.render(scene, camera);
    gl.readRenderTargetPixels(rt, 0, 0, cols, rows, buf);
    gl.setRenderTarget(null);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < rows; y++) {
      const py = rows - 1 - y; // WebGL читает снизу вверх
      for (let x = 0; x < cols; x++) {
        const i = (py * cols + x) * 4, r = buf[i], g = buf[i + 1], b = buf[i + 2];
        const L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        const mx = Math.max(r, g, b) / 255;
        if (mx < 0.1) continue;
        const ci = Math.min(RAMP.length - 1, Math.floor(Math.pow(mx, 0.55) * (RAMP.length - 0.01)));
        if (ci === 0) continue;
        let ink = INK.gray;
        if (r > 60 && r > g * 1.25 && g > b * 1.5) ink = INK.amber;
        else if (r > 60 && r > g * 2.2 && r > b * 2.2) ink = INK.red;
        else if (g > 60 && g > r * 1.4) ink = INK.green;
        const a = ink === INK.gray ? 0.25 + L * 0.75 : 0.45 + mx * 0.55;
        ctx.fillStyle = `rgba(${ink[0]},${ink[1]},${ink[2]},${a.toFixed(2)})`;
        ctx.fillText(RAMP[ci], x * cw, y * ch);
      }
    }
    // подписи поверх ASCII: часы суток и вечернее окно, проецируются из 3D
    const labels = api.labels?.();
    if (labels) {
      const fs = Math.round(ch * 1.05);
      ctx.font = `500 ${fs}px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.textAlign = "center";
      for (const l of labels) {
        const v = l.pos.clone().project(camera);
        if (v.z > 1) continue;
        const sx = (v.x * 0.5 + 0.5) * cols * cw, sy = (-v.y * 0.5 + 0.5) * rows * ch;
        const tw = ctx.measureText(l.text).width;
        const sxc = Math.max(tw / 2 + fs, Math.min(cols * cw - tw / 2 - fs, sx));
        ctx.fillStyle = "rgba(7,8,13,.85)";
        ctx.fillRect(sxc - tw / 2 - fs * 0.4, sy - fs * 0.15, tw + fs * 0.8, fs * 1.3);
        ctx.fillStyle = l.accent ? "rgb(240,160,75)" : "rgb(238,240,245)";
        ctx.fillText(l.text, sxc, sy);
      }
      ctx.textAlign = "left";
      ctx.font = `500 ${ch / 1.18}px "IBM Plex Mono", ui-monospace, monospace`;
    }
  }

  const loop = t => { draw(t); requestAnimationFrame(loop); };
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { rootMargin: "80px" }).observe(canvas);
  resize();
  if (!reduce) requestAnimationFrame(loop);
  return { ...api, redraw: () => draw(performance.now(), true) };
}

const amber = () => new MeshLambertMaterial({ color: new Color(1.0, 0.55, 0.12) });
const neutral = (v = 0.8) => new MeshLambertMaterial({ color: new Color(v, v, v) });

/* ───────── сцена 1: сутки по часам, 24 столбца по кругу ───────── */
function ringScene(scene, camera) {
  camera.position.set(0, 8.8, 14); camera.lookAt(0, 1.6, 0);
  const root = new Group(); scene.add(root);
  const R = 5.2, bars = [];
  const base = new Mesh(new TorusGeometry(R, 0.05, 6, 160), neutral(0.55));
  base.rotation.x = Math.PI / 2; root.add(base);
  const outer = new Mesh(new TorusGeometry(R + 1.25, 0.035, 6, 200), neutral(0.35));
  outer.rotation.x = Math.PI / 2; root.add(outer);
  for (let h = 0; h < 24; h++) {
    const ev = h >= 18 && h <= 22;
    const geo = new BoxGeometry(0.78, 1, 0.78); geo.translate(0, 0.5, 0);
    const m = new Mesh(geo, ev ? amber() : neutral(1));
    const a = (h / 24) * Math.PI * 2;
    m.position.set(Math.sin(a) * R, 0, -Math.cos(a) * R);
    m.rotation.y = -a;
    m.scale.y = 0.01;
    root.add(m); bars.push(m);
    if (h % 6 === 0) {
      const tick = new Mesh(new BoxGeometry(0.16, 0.16, 0.9), neutral(0.6));
      tick.position.set(Math.sin(a) * (R + 1.6), 0.1, -Math.cos(a) * (R + 1.6)); tick.rotation.y = -a; root.add(tick);
    }
  }
  const target = new Array(24).fill(0.01);
  let evText = "";
  const lab = (h, r, y) => { const a = (h / 24) * Math.PI * 2; return new Vector3(Math.sin(a) * r, y, -Math.cos(a) * r); };
  const marks = [[0, "00:00"], [6, "06:00"], [12, "12:00"], [18, "18:00"]].map(([h, t]) => ({ p: lab(h, R + 1.25, 0.15), text: t }));
  let spin = reduce ? 0.35 : 0, vel = 0, drag = null;
  const el = document.getElementById("ring");
  el.addEventListener("pointerdown", e => { drag = e.clientX; el.setPointerCapture(e.pointerId); });
  el.addEventListener("pointermove", e => { if (drag == null) return; vel = (e.clientX - drag) * 0.006; spin += vel; drag = e.clientX; });
  el.addEventListener("pointerup", () => { drag = null; });
  return {
    set(per) { const w = P[per].w; evText = `${P[per].n}, 18:30–22:30: ${Math.round(w * 0.64)} контактов`; for (let h = 0; h < 24; h++) target[h] = Math.max(0.06, (w * SHARE[h]) / 28.2 * 5.6); },
    tick(dt) {
      if (drag == null) { vel *= 0.94; spin += vel + dt * 0.16; }
      root.rotation.y = spin;
      bars.forEach((b, i) => { b.scale.y += (target[i] - b.scale.y) * Math.min(1, dt * 4); });
    },
    snap() { bars.forEach((b, i) => { b.scale.y = target[i]; }); root.rotation.y = spin; },
    labels() {
      root.updateMatrixWorld();
      const out = marks.map(m => ({ pos: m.p.clone().applyMatrix4(root.matrixWorld), text: m.text }));
      const top = lab(20.5, R, bars[20].scale.y + 0.7).applyMatrix4(root.matrixWorld);
      out.push({ pos: top, text: evText, accent: true });
      return out;
    },
  };
}

const ring = asciiStage(document.getElementById("ring"), ringScene, { font: 9, fov: 38, fit: { fov: 38, aspect: 1.3 } });


/* ───────── счётчики ───────── */
function count(el, to, dec = 0, suffix = "") {
  const from = parseFloat((el.dataset.v || "0").replace(",", ".")) || 0;
  el.dataset.v = to;
  if (reduce) { el.textContent = fmt(to, dec) + suffix; return; }
  const o = { v: from };
  el._a?.stop(); el._a = animate(o.v, to, { duration: 0.9, ease: EASE, onUpdate: v => { el.textContent = fmt(v, dec) + suffix; } });
}

/* ───────── период ───────── */
function setPer(i) {
  state.per = i;
  $$("[data-p]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.p === i));
  const p = P[i], need = (BASE_H * p.w) / BASE_W;
  count($("#kWarm"), p.w); count($("#kHot"), p.h); count($("#kHours"), Math.round(need), 0, " ч"); count($("#kShift"), Math.ceil(need / CAP));
  const ref = ["", "к июню", "к июлю"][i];
  if (i) { const q = P[i - 1]; $("#kWarmD").textContent = `+${Math.round((p.w / q.w - 1) * 100)}% ${ref}`; $("#kHotD").textContent = `+${Math.round((p.h / q.h - 1) * 100)}% ${ref}`; }
  else { $("#kWarmD").textContent = "базовый месяц"; $("#kHotD").textContent = "базовый месяц"; }
  $("#kHoursD").textContent = `${fmt(need / CAP)} смены по 7 ч`;
  $("#ringCap").textContent = `${p.n[0].toUpperCase() + p.n.slice(1)}: ${p.w} контактов в день, из них около ${Math.round(p.w * 0.64)} вечером`;
  drawMonths();
  ring?.set(i); if (reduce) { ring?.snap(); ring?.redraw(); }
  calc();
}

/* ───────── график по месяцам ───────── */
function drawMonths() {
  const box = $("#months");
  if (!box.children.length) {
    box.innerHTML = P.map((p, i) => `<button class="mrow" data-p="${i}"><span class="ml">${p.n[0].toUpperCase() + p.n.slice(1)}</span><span class="track"><span class="fill" style="width:0"></span></span><span class="mv">${p.w}</span><span class="mh">${p.h} гор.</span></button>`).join("");
    $$("#months [data-p]").forEach(b => (b.onclick = () => setPer(+b.dataset.p)));
    requestAnimationFrame(() => requestAnimationFrame(() => $$("#months .fill").forEach((f, i) => (f.style.width = (P[i].w / 200) * 100 + "%"))));
  }
  $$("#months .mrow").forEach((b, i) => b.setAttribute("aria-pressed", i === state.per));
}

/* ───────── воронка ───────── */
const F = {
  warm: { s: [["Начали диалог", 64], ["Оформили заказ или внесли деньги", 18], ["Полностью оплатили за 14 дней", 7]], note: "Из 100 тёплых контактов 64 начинают диалог, но до полной оплаты доходят 7" },
  hot: { s: [["Начали диалог", 82], ["Оформили заказ или внесли деньги", 61], ["Полностью оплатили за 14 дней", 43]], note: "Горячая заявка самая ценная: 43 из 100 оплачивают полностью. Ей нужен ответ человека в первые минуты" },
};
function drawFun() {
  const f = F[state.fun], box = $("#funnelChart");
  $$("[data-f]").forEach(b => b.setAttribute("aria-pressed", b.dataset.f === state.fun));
  $("#funNote").textContent = f.note;
  count($("#funBig"), f.s[2][1]);
  if (!box.children.length) box.innerHTML = f.s.map(() => `<div class="frow"><div class="fl"><b style="font-weight:400"></b><span></span></div><div class="track"><div class="fill" style="width:0"></div></div></div>`).join("");
  [...box.children].forEach((row, k) => {
    row.querySelector("b").textContent = f.s[k][0];
    count(row.querySelector("span"), f.s[k][1], 0, " из 100");
    requestAnimationFrame(() => (row.querySelector(".fill").style.width = f.s[k][1] + "%"));
  });
}

/* ───────── смена: столбик на каждого менеджера ───────── */
const PERSON = '<svg viewBox="0 0 22 28" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="7" r="4.5"/><path d="M2.5 27c0-5.2 3.8-9 8.5-9s8.5 3.8 8.5 9"/><path d="M5.5 7.5c0-3.4 2.5-6 5.5-6s5.5 2.6 5.5 6"/><path d="M15.8 9.5l.6 2.2-2.4.6"/></svg>';
function drawCrew(n, load, st) {
  const cols = $("#crewCols"), chart = $("#crew");
  chart.dataset.s = st;
  while (cols.children.length < n) { const c = document.createElement("div"); c.className = "col"; c.innerHTML = '<div class="bar"></div>' + PERSON; cols.appendChild(c); if (!reduce) animate(c, { opacity: [0, 1], y: [8, 0] }, SPRING); }
  while (cols.children.length > n) cols.lastChild.remove();
  const svgH = cols.querySelector("svg")?.getBoundingClientRect().height || 28;
  const pct = Math.min(load, 11) / 11;
  requestAnimationFrame(() => $$(".bar", cols).forEach(b => (b.style.height = `calc((100% - ${svgH + 8}px) * ${pct})`)));
  const cap = { green: "запас", amber: "полная загрузка", red: "перегрузка" }[st];
  $("#crewCap").textContent = `В смене ${n} чел., у каждого ${fmt(load)} ч из 7: ${cap}`;
}

/* ───────── нагрузка ───────── */
function calc() {
  const n = state.n, p = P[state.per], L = state.launch;
  const w = L ? LAUNCH : p.w, hot = L ? Math.round((18 * LAUNCH) / 176) : p.h;
  const need = L ? (BASE_H * LAUNCH) / BASE_W : (BASE_H * p.w) / BASE_W, load = need / n;
  $("#nOut").textContent = n;
  $("#perLbl").textContent = L ? "день запуска" : p.n;
  count($("#load"), load, 1);
  $("#needH").textContent = Math.round(need);
  $("#perM").textContent = fmt(w / n); $("#perHot").textContent = fmt(hot / n);
  let s, st;
  if (load > CAP) { s = `Дефицит: не хватает ${Math.ceil(need / CAP - n)} чел. в смене`; st = "red"; }
  else if (load >= CAP * 0.85) { s = "Баланс: команда загружена полностью"; st = "amber"; }
  else { s = `Резерв: запас ${fmt(n - need / CAP)} чел. на пики`; st = "green"; }
  $("#status").textContent = s; $("#status").dataset.s = st;
  drawCrew(n, load, st);
}
const range = $("#nRange");
range.addEventListener("input", () => { state.n = +range.value; calc(); });
$$("[data-n]").forEach(b => (b.onclick = () => { range.value = b.dataset.n; state.n = +b.dataset.n; calc(); }));
$("#launch").addEventListener("change", e => { state.launch = e.target.checked; calc(); });
$$("[data-f]").forEach(b => (b.onclick = () => { state.fun = b.dataset.f; drawFun(); }));
$$("#periodSeg [data-p]").forEach(b => (b.onclick = () => setPer(+b.dataset.p)));

/* ───────── рекомендация ───────── */
$$("[data-rec]").forEach(b => (b.onclick = () => {
  const rec = $("#rec");
  if (!rec.classList.contains("open")) {
    rec.classList.add("open");
    if (!reduce) animate("#rec .step", { opacity: [0, 1], y: [12, 0] }, { ...SPRING, delay: stagger(0.06, { startDelay: 0.15 }) });
  }
  setTimeout(() => { $("#recbox").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }); $("#recbox").focus({ preventScroll: true }); }, 80);
}));

/* ───────── песочные часы ascii.rest ───────── */
const hg = $("#hourglass");
if (hg) mount(hg, hourglass);

/* ───────── таймлайн ожидания: 20:14 → 04:54 ───────── */
function wait() {
  const el = $("#waitbar"), W = innerWidth < 600 ? 26 : 52;
  const o = { p: 0 };
  const paint = () => {
    const n = Math.round(o.p * W), mins = Math.round(o.p * 520), t = 20 * 60 + 14 + mins;
    const hh = String(Math.floor(t / 60) % 24).padStart(2, "0"), mm = String(t % 60).padStart(2, "0");
    el.innerHTML = `<span class="e">●</span>${"━".repeat(n)}<i>${"─".repeat(W - n)}</i>${o.p >= 1 ? '<span class="g">●</span>' : '<i>○</i>'}`;
    $("#waitClock").textContent = `${hh}:${mm}`;
    $("#waitSpent").textContent = `${Math.floor(mins / 60)} ч ${String(mins % 60).padStart(2, "0")} м`;
  };
  if (reduce) { o.p = 1; paint(); return; }
  paint();
  inView("#speed", () => { animate(0, 1, { duration: 3.2, ease: "easeInOut", onUpdate: p => { o.p = p; paint(); } }); }, { margin: "0px 0px -30% 0px" });
}

/* ───────── появление секций ───────── */
if (!reduce && "IntersectionObserver" in window) {
  $$("[data-reveal]").forEach(el => { el.style.opacity = 0; el.style.transform = "translateY(16px)"; });
  inView("[data-reveal]", el => { animate(el, { opacity: 1, y: 0 }, { ...SPRING }); }, { margin: "0px 0px -12% 0px" });
  // пружинный отклик кнопок и переключателей
  press(".btn, .seg button, .presets button, .mrow", el => { animate(el, { scale: 0.96 }, { type: "spring", stiffness: 600, damping: 30 }); return () => animate(el, { scale: 1 }, { type: "spring", stiffness: 500, damping: 18 }); });
  hover(".btn-primary", el => { animate(el, { y: -1 }, SPRING); return () => animate(el, { y: 0 }, SPRING); });
  // герой появляется по словам
  animate(".hero-copy > *", { opacity: [0, 1], y: [20, 0] }, { ...SPRING, delay: stagger(0.08) });
  animate(".hero-stage", { opacity: [0, 1], scale: [0.96, 1] }, { duration: 1.2, ease: EASE, delay: 0.2 });
}

/* ───────── расписание смен на шкале суток ───────── */
function drawShifts() {
  const seg = (a, b, bg) => `<span class="seg-b" style="left:${(a / 24) * 100}%;width:${((b - a) / 24) * 100}%;background:${bg}"></span>`;
  const ticks = [0, 6, 12, 18, 24].map(h => `<span class="t" style="left:${(h / 24) * 100}%">${String(h).padStart(2, "0")}:00</span>`).join("");
  $("#shifts").innerHTML = [
    `<div class="srow ax"><span></span><div class="tl">${ticks}</div><span></span></div>`,
    `<div class="srow"><span>День</span><div class="tl">${seg(10, 19, "var(--t1)")}</div><span class="r">3 чел., 10–19</span></div>`,
    `<div class="srow"><span>Вечер</span><div class="tl">${seg(14, 23, "var(--accent)")}</div><span class="r">4 чел., 14–23</span></div>`,
    `<div class="srow"><span>Заявки</span><div class="tl">${seg(18.5, 22.5, "repeating-linear-gradient(135deg,rgba(240,160,75,.9) 0 4px,rgba(240,160,75,.35) 4px 8px)")}</div><span class="r">64% потока</span></div>`,
  ].join("");
}
drawShifts();

let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { calc(); }, 150); });
setPer(2); drawFun(); wait();
