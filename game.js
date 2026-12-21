/* Bloom Signal — a one-song rhythm game where every hit grows a flower.
 * Plain canvas + Web Audio, no libraries. */
(() => {
  "use strict";

  // ---------- constants ----------
  const LANES = [
    { name: "up",    ang: -Math.PI / 2, color: "#ff5fa2", hue: 330, keys: ["ArrowUp", "KeyW", "KeyI"] },
    { name: "right", ang: 0,            color: "#ffd166", hue: 42,  keys: ["ArrowRight", "KeyD", "KeyL"] },
    { name: "down",  ang: Math.PI / 2,  color: "#4ee6c1", hue: 165, keys: ["ArrowDown", "KeyS", "KeyK"] },
    { name: "left",  ang: Math.PI,      color: "#7aa2ff", hue: 222, keys: ["ArrowLeft", "KeyA", "KeyJ"] },
  ];
  const WIN = { perfect: 0.045, great: 0.09, good: 0.135 };
  const JUDGE = {
    perfect: { pts: 300, text: "PERFECT", color: "#fff3a8" },
    great:   { pts: 200, text: "GREAT",   color: "#9fffe0" },
    good:    { pts: 100, text: "GOOD",    color: "#b9c8ff" },
    miss:    { pts: 0,   text: "MISS",    color: "#ff6b7d" },
  };
  const MODES = {
    chill: { label: "CHILL", sub: "beats only · any key or tap", approach: 1.75, anyLane: true },
    bloom: { label: "BLOOM", sub: "four directions · arrows / WASD / tap", approach: 1.35, anyLane: false },
  };

  const params = new URLSearchParams(location.search);
  const RECORD = params.has("record");
  const AUTOPLAY = RECORD || params.has("autoplay");

  // ---------- seeded rng (deterministic gardens for recording) ----------
  let seed = RECORD ? 1234567 : (Date.now() & 0xffffffff);
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const rr = (a, b) => a + (b - a) * rnd();

  // ---------- canvas ----------
  const cv = document.getElementById("game");
  const ctx = cv.getContext("2d");
  let W = 0, H = 0, DPR = 1, CX = 0, CY = 0, U = 1; // U = layout unit
  const garden = document.createElement("canvas");
  const gctx = garden.getContext("2d");
  function resize() {
    DPR = RECORD ? 1 : Math.min(2, window.devicePixelRatio || 1);
    W = RECORD ? 1280 : window.innerWidth;
    H = RECORD ? 720 : window.innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    if (RECORD) { cv.style.width = W + "px"; cv.style.height = H + "px"; }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    CX = W / 2; CY = H / 2 + (H > 500 ? 10 : 0);
    U = Math.min(W, H) / 720;
    const old = garden.width ? garden : null;
    const snap = old && garden.width ? (() => { const c = document.createElement("canvas"); c.width = garden.width; c.height = garden.height; c.getContext("2d").drawImage(garden, 0, 0); return c; })() : null;
    garden.width = cv.width; garden.height = cv.height;
    gctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (snap) gctx.drawImage(snap, 0, 0, snap.width, snap.height, 0, 0, W, H);
    buildStars();
  }
  const R_HIT = () => 118 * U;
  const R_CORE = () => 46 * U;
  const R_SPAWN = () => Math.hypot(W, H) * 0.55;

  // ---------- background stars (drawn once per resize) ----------
  const bg = document.createElement("canvas");
  function buildStars() {
    bg.width = cv.width; bg.height = cv.height;
    const b = bg.getContext("2d");
    b.setTransform(DPR, 0, 0, DPR, 0, 0);
    const g = b.createRadialGradient(CX, CY, 0, CX, CY, Math.hypot(W, H) * 0.6);
    g.addColorStop(0, "#1b1036"); g.addColorStop(0.55, "#0d0920"); g.addColorStop(1, "#05040b");
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    let s = 99;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 220; i++) {
      b.globalAlpha = 0.15 + r() * 0.5;
      b.fillStyle = r() < 0.2 ? "#ffd6f0" : "#cbd7ff";
      b.beginPath(); b.arc(r() * W, r() * H, r() * 1.4 + 0.2, 0, 7); b.fill();
    }
    b.globalAlpha = 1;
  }

  // ---------- audio ----------
  let actx = null, songBuf = null, sfxBufs = {}, songSrc = null, master = null, analyser = null, freq = null;
  const b64ToBuf = (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
  async function initAudio() {
    if (actx) return;
    actx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
    master = actx.createGain(); master.gain.value = 0.9;
    analyser = actx.createAnalyser(); analyser.fftSize = 256; freq = new Uint8Array(analyser.frequencyBinCount);
    master.connect(analyser); analyser.connect(actx.destination);
    songBuf = await actx.decodeAudioData(b64ToBuf(window.SONG_B64));
    if (window.SFX) {
      for (const [k, v] of Object.entries(window.SFX)) {
        try { sfxBufs[k] = await actx.decodeAudioData(b64ToBuf(v)); } catch (e) { /* fall back to synth */ }
      }
    }
  }
  function playSfx(name, { rate = 1, gain = 0.5 } = {}) {
    if (RECORD) { recEvents.push([recClock, name, rate, gain]); return; }
    if (!actx) return;
    const buf = sfxBufs[name];
    const g = actx.createGain(); g.gain.value = gain; g.connect(master);
    if (buf) {
      const s = actx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate; s.connect(g); s.start();
      return;
    }
    // synth fallback: soft bell
    const o = actx.createOscillator(); o.type = "triangle";
    o.frequency.value = (name === "miss" ? 140 : 660) * rate;
    const e = actx.createGain(); e.gain.setValueAtTime(0.0001, actx.currentTime);
    e.gain.exponentialRampToValueAtTime(0.4, actx.currentTime + 0.005);
    e.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.25);
    o.connect(e); e.connect(g); o.start(); o.stop(actx.currentTime + 0.3);
  }

  // ---------- state ----------
  const store = (() => { try { return window.localStorage; } catch (e) { return null; } })();
  let screen = "title";   // title | play | pause | results
  let mode = (store && store.getItem("bs-mode")) || "bloom";
  let userOffset = Number((store && store.getItem("bs-offset")) || 0); // ms, + = notes later
  let startAt = 0, pausedAt = 0, songT = -2;
  let notes = [], nextMiss = 0;
  let score = 0, combo = 0, maxCombo = 0, counts = { perfect: 0, great: 0, good: 0, miss: 0 };
  let blooms = 0, fullBloom = 0; // fullBloom: 0..1 pulse when combo milestones hit
  const popups = [], particles = [], rings = [], growing = [];
  const press = [0, 0, 0, 0]; // receptor flash
  let shake = 0, lastBeatIdx = -1, beatPulse = 0, titleT = 0, resultsAt = 0, flash = 0;
  let recClock = 0; // record mode clock
  let rayLevel = 0;
  const recEvents = []; // record mode: [time, sfx, rate, gain] for the video's audio mix
  const chart = window.CHART;

  function resetRun() {
    const src = chart.modes[mode];
    notes = src.map((n, i) => ({ t: n.t, l: n.l, i, hit: false, missed: false, judged: null }));
    nextMiss = 0; score = 0; combo = 0; maxCombo = 0; blooms = 0;
    counts = { perfect: 0, great: 0, good: 0, miss: 0 };
    popups.length = particles.length = rings.length = growing.length = 0;
    gctx.clearRect(0, 0, W, H);
    lastBeatIdx = -1; fullBloom = 0; flash = 0;
  }

  function nowSong() {
    if (RECORD) return recClock;
    if (!actx) return -2;
    const lat = (actx.outputLatency || 0) + (actx.baseLatency || 0) * 0.5;
    return actx.currentTime - lat - startAt - userOffset / 1000;
  }

  async function startRun() {
    await initAudio();
    if (actx.state === "suspended") await actx.resume();
    resetRun();
    screen = "play";
    if (!RECORD) {
      songSrc = actx.createBufferSource(); songSrc.buffer = songBuf; songSrc.connect(master);
      startAt = actx.currentTime + 1.2; // short lead-in
      songSrc.start(startAt);
      songSrc.onended = () => { if (screen === "play") finish(); };
    }
  }
  function pause() {
    if (screen !== "play" || RECORD) return;
    pausedAt = actx.currentTime - startAt;
    try { songSrc.onended = null; songSrc.stop(); } catch (e) {}
    screen = "pause";
  }
  function resume() {
    if (screen !== "pause") return;
    songSrc = actx.createBufferSource(); songSrc.buffer = songBuf; songSrc.connect(master);
    const lead = 1.0;
    startAt = actx.currentTime + lead - pausedAt;
    // restart from a bit earlier so you can catch up
    const from = Math.max(0, pausedAt);
    songSrc.start(actx.currentTime + lead, from);
    songSrc.onended = () => { if (screen === "play") finish(); };
    screen = "play";
  }
  function quitToTitle() {
    try { if (songSrc) { songSrc.onended = null; songSrc.stop(); } } catch (e) {}
    screen = "title";
  }
  function finish() {
    screen = "results"; resultsAt = 0;
    const best = Number((store && store.getItem("bs-best-" + mode)) || 0);
    if (score > best && store) store.setItem("bs-best-" + mode, String(score));
    if (counts.miss === 0 && notes.length) playSfx("fullcombo", { gain: 0.9 });
    else playSfx("complete", { gain: 0.9 });
  }

  // ---------- judging ----------
  function judge(note, dt) {
    const a = Math.abs(dt);
    const kind = a <= WIN.perfect ? "perfect" : a <= WIN.great ? "great" : "good";
    note.hit = true; note.judged = kind;
    counts[kind]++;
    combo++; maxCombo = Math.max(maxCombo, combo);
    const mult = 1 + Math.min(1, Math.floor(combo / 10) * 0.1);
    score += Math.round(JUDGE[kind].pts * mult);
    const lane = LANES[note.l];
    const px = CX + Math.cos(lane.ang) * R_HIT(), py = CY + Math.sin(lane.ang) * R_HIT();
    popups.push({ x: px, y: py, text: JUDGE[kind].text, color: JUDGE[kind].color, t: 0, big: kind === "perfect" });
    burst(px, py, lane, kind === "perfect" ? 22 : 14);
    rings.push({ x: px, y: py, r: 8 * U, color: lane.color, t: 0 });
    plantFlower(note.l, kind);
    press[note.l] = 1;
    if (kind === "perfect") shake = Math.min(6, shake + 2.2);
    playSfx("hit", { rate: [1.0, 1.122, 1.26, 0.891][note.l] * (kind === "perfect" ? 1 : 0.97), gain: kind === "perfect" ? 0.32 : 0.24 });
    if (combo > 0 && combo % 50 === 0) { fullBloom = 1; playSfx("combo", { gain: 0.85 }); popups.push({ x: CX, y: CY - R_HIT() - 70 * U, text: combo + " COMBO · FULL BLOOM", color: "#ffd6f0", t: 0, big: true, banner: true }); }
  }
  function missNote(note) {
    note.missed = true; note.judged = "miss"; counts.miss++;
    if (combo >= 10) playSfx("miss", { gain: 0.5 });
    combo = 0; flash = 1;
    const lane = LANES[note.l];
    popups.push({ x: CX + Math.cos(lane.ang) * R_HIT(), y: CY + Math.sin(lane.ang) * R_HIT(), text: "MISS", color: JUDGE.miss.color, t: 0 });
  }
  function laneInput(l) {
    if (screen !== "play") return;
    const t = nowSong();
    press[l] = Math.max(press[l], 0.6);
    let best = null, bestA = 1e9;
    for (let i = nextMiss; i < notes.length; i++) {
      const n = notes[i];
      if (n.t - t > WIN.good) break;
      if (n.hit || n.missed) continue;
      if (!MODES[mode].anyLane && n.l !== l) continue;
      const a = Math.abs(n.t - t);
      if (a <= WIN.good && a < bestA) { best = n; bestA = a; }
    }
    if (best) judge(best, best.t - t);
  }

  // ---------- garden ----------
  function plantFlower(l, kind) {
    const lane = LANES[l];
    const maxR = Math.min(Math.hypot(W, H) * 0.5, Math.max(W, H) * 0.48);
    blooms++;
    let x = 0, y = 0, ang = 0, ok = false;
    for (let tries = 0; tries < 6 && !ok; tries++) {
      ang = lane.ang + rr(-0.62, 0.62);
      const dist = rr(R_HIT() + 46 * U, maxR);
      x = CX + Math.cos(ang) * dist; y = CY + Math.sin(ang) * dist;
      ok = x > 12 && y > 70 * U && x < W - 12 && y < H - 30 * U; // keep HUD clear
    }
    if (!ok) return;
    const size = (kind === "perfect" ? rr(13, 22) : kind === "great" ? rr(10, 16) : rr(7, 11)) * U;
    const petals = 5 + Math.floor(rnd() * 4);
    const hue = lane.hue + rr(-18, 18);
    growing.push({ x, y, size, petals, hue, rot: rnd() * 6.28, t: 0, kind, stem: ang + Math.PI + rr(-0.4, 0.4) });
  }
  function drawFlower(c, f, grow, alpha = 1) {
    const s = f.size * easeOutBack(Math.min(1, grow));
    if (s <= 0.1) return;
    c.save();
    c.globalAlpha = alpha;
    c.translate(f.x, f.y);
    // stem
    c.strokeStyle = `hsla(${(f.hue + 120) % 360},45%,45%,0.55)`;
    c.lineWidth = Math.max(1, s * 0.12);
    c.beginPath(); c.moveTo(0, 0);
    c.quadraticCurveTo(Math.cos(f.stem + 0.5) * s * 1.2, Math.sin(f.stem + 0.5) * s * 1.2, Math.cos(f.stem) * s * 2.1, Math.sin(f.stem) * s * 2.1);
    c.stroke();
    c.rotate(f.rot + grow * 0.6);
    for (let i = 0; i < f.petals; i++) {
      c.rotate((Math.PI * 2) / f.petals);
      const g = c.createLinearGradient(0, 0, 0, -s);
      g.addColorStop(0, `hsla(${f.hue},90%,78%,0.95)`);
      g.addColorStop(1, `hsla(${f.hue + 20},95%,62%,0.85)`);
      c.fillStyle = g;
      c.beginPath(); c.ellipse(0, -s * 0.55, s * 0.32, s * 0.6, 0, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = `hsl(${(f.hue + 180) % 360},95%,72%)`;
    c.beginPath(); c.arc(0, 0, s * 0.22, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  // ---------- particles ----------
  function burst(x, y, lane, n) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, sp = rr(80, 320) * U;
      particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rr(0.35, 0.7), t: 0, color: lane.color, r: rr(1.5, 3.5) * U });
    }
  }

  // ---------- easing ----------
  const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);

  // ---------- update ----------
  let lastFrame = performance.now();
  function update(dt) {
    titleT += dt;
    if (screen === "results") resultsAt += dt;
    for (let i = 0; i < 4; i++) press[i] = Math.max(0, press[i] - dt * 4);
    shake = Math.max(0, shake - dt * 18);
    fullBloom = Math.max(0, fullBloom - dt * 0.8);
    flash = Math.max(0, flash - dt * 3);
    beatPulse = Math.max(0, beatPulse - dt * 4);

    if (screen === "play") {
      songT = nowSong();
      // beat pulse
      const beats = chart.beats;
      let bi = lastBeatIdx;
      while (bi + 1 < beats.length && beats[bi + 1] <= songT) bi++;
      if (bi !== lastBeatIdx) { lastBeatIdx = bi; beatPulse = 1; }
      // autoplay
      if (AUTOPLAY) {
        for (let i = nextMiss; i < notes.length; i++) {
          const n = notes[i];
          if (n.t > songT) break;
          if (!n.hit && !n.missed) {
            const r = rnd();
            const off = r < 0.86 ? rr(-0.02, 0.02) : r < 0.97 ? rr(0.05, 0.08) : rr(0.095, 0.12);
            judge(n, off);
          }
        }
      }
      // misses
      while (nextMiss < notes.length) {
        const n = notes[nextMiss];
        if (n.hit) { nextMiss++; continue; }
        if (songT - n.t > WIN.good) { missNote(n); nextMiss++; continue; }
        break;
      }
      if (RECORD && songT > chart.duration + 0.2) finish();
      if (!RECORD && songT > chart.duration + 1.5) finish();
    }
    // flowers growing → bake into garden layer when done
    for (let i = growing.length - 1; i >= 0; i--) {
      const f = growing[i]; f.t += dt * 2.4;
      if (f.t >= 1) { f.t = 1; drawFlower(gctx, f, 1); growing.splice(i, 1); }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92;
      if (p.t > p.life) particles.splice(i, 1);
    }
    for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.t += dt; r.r += 260 * U * dt; if (r.t > 0.35) rings.splice(i, 1); }
    for (let i = popups.length - 1; i >= 0; i--) { const p = popups[i]; p.t += dt; if (p.t > (p.banner ? 1.6 : 0.6)) popups.splice(i, 1); }
  }

  // ---------- draw ----------
  function bass() {
    if (!analyser || RECORD) return beatPulse * 0.6;
    analyser.getByteFrequencyData(freq);
    let s = 0; for (let i = 1; i < 8; i++) s += freq[i];
    return s / (7 * 255);
  }
  function draw() {
    ctx.save();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.drawImage(bg, 0, 0, W, H);
    const b = bass();
    if (shake > 0) ctx.translate(rr(-shake, shake), rr(-shake, shake));

    // aura
    const auraR = R_HIT() * (2.2 + b * 0.8 + fullBloom * 1.2);
    const aura = ctx.createRadialGradient(CX, CY, R_CORE(), CX, CY, auraR);
    aura.addColorStop(0, `rgba(255,95,162,${0.16 + b * 0.18 + fullBloom * 0.2})`);
    aura.addColorStop(1, "rgba(255,95,162,0)");
    ctx.fillStyle = aura; ctx.fillRect(0, 0, W, H);

    // light rays in the loudest parts of the song
    const sec = (screen === "play" && chart.sections && lastBeatIdx >= 0) ? chart.sections[Math.min(lastBeatIdx, chart.sections.length - 1)] : 0;
    rayLevel += ((sec === 2 ? 1 : 0) - rayLevel) * 0.05;
    if (rayLevel > 0.02) {
      ctx.save(); ctx.translate(CX, CY); ctx.rotate(songT * 0.15);
      const n = 12, len = Math.hypot(W, H);
      for (let i = 0; i < n; i++) {
        ctx.rotate((Math.PI * 2) / n);
        const g2 = ctx.createLinearGradient(0, 0, len * 0.6, 0);
        g2.addColorStop(0, `rgba(255,190,230,${0.10 * rayLevel * (0.6 + beatPulse * 0.8)})`); g2.addColorStop(1, "rgba(255,190,230,0)");
        ctx.fillStyle = g2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, -len * 0.08); ctx.lineTo(len, len * 0.08); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    // garden
    ctx.globalAlpha = screen === "play" || screen === "pause" ? 0.62 + fullBloom * 0.38 : 1;
    ctx.drawImage(garden, 0, 0, W, H);
    ctx.globalAlpha = 1;
    for (const f of growing) drawFlower(ctx, f, f.t);

    if (screen === "title") drawTitle(b);
    else {
      const fade = screen === "results" ? Math.max(0, 1 - resultsAt * 2) : 1;
      ctx.globalAlpha = fade;
      if (fade > 0) { drawLanes(); drawNotes(); drawCore(b); }
      ctx.globalAlpha = 1;
      drawFx();
      drawHud();
      if (screen === "pause") drawPause();
      if (screen === "results") drawResults();
    }
    if (flash > 0) { ctx.fillStyle = `rgba(255,60,90,${flash * 0.08})`; ctx.fillRect(-20, -20, W + 40, H + 40); }
    ctx.restore();
  }

  function drawLanes() {
    const rh = R_HIT();
    for (let l = 0; l < 4; l++) {
      const L = LANES[l];
      const ex = CX + Math.cos(L.ang) * R_SPAWN(), ey = CY + Math.sin(L.ang) * R_SPAWN();
      const g = ctx.createLinearGradient(CX, CY, ex, ey);
      g.addColorStop(0, L.color + "55"); g.addColorStop(1, L.color + "00");
      ctx.strokeStyle = g; ctx.lineWidth = 2 * U;
      ctx.beginPath(); ctx.moveTo(CX + Math.cos(L.ang) * rh, CY + Math.sin(L.ang) * rh); ctx.lineTo(ex, ey); ctx.stroke();
      // receptor
      const rx = CX + Math.cos(L.ang) * rh, ry = CY + Math.sin(L.ang) * rh;
      ctx.save(); ctx.translate(rx, ry); ctx.rotate(L.ang + Math.PI / 2);
      const p = press[l];
      ctx.shadowColor = L.color; ctx.shadowBlur = 10 + p * 30;
      ctx.strokeStyle = L.color; ctx.lineWidth = (2.5 + p * 2) * U;
      petalPath(ctx, 20 * U * (1 + p * 0.18));
      ctx.stroke();
      if (p > 0) { ctx.globalAlpha = p * 0.6; ctx.fillStyle = L.color; ctx.fill(); }
      ctx.restore();
    }
  }
  function petalPath(c, s) {
    c.beginPath();
    c.moveTo(0, -s * 1.15);
    c.quadraticCurveTo(s * 0.95, -s * 0.2, 0, s * 0.85);
    c.quadraticCurveTo(-s * 0.95, -s * 0.2, 0, -s * 1.15);
    c.closePath();
  }
  function drawNotes() {
    const ap = MODES[mode].approach, rh = R_HIT(), rs = R_SPAWN();
    for (let i = nextMiss; i < notes.length; i++) {
      const n = notes[i];
      const dt = n.t - songT;
      if (dt > ap) break;
      if (n.hit || n.missed) continue;
      const k = dt / ap; // 1 → spawn, 0 → hit
      const r = rh + (rs - rh) * k;
      const L = LANES[n.l];
      const x = CX + Math.cos(L.ang) * r, y = CY + Math.sin(L.ang) * r;
      ctx.save(); ctx.translate(x, y); ctx.rotate(L.ang + Math.PI / 2);
      // trail
      const tg = ctx.createLinearGradient(0, 0, 0, 70 * U);
      tg.addColorStop(0, L.color + "aa"); tg.addColorStop(1, L.color + "00");
      ctx.fillStyle = tg; ctx.fillRect(-5 * U, 0, 10 * U, 70 * U);
      ctx.shadowColor = L.color; ctx.shadowBlur = 18;
      ctx.fillStyle = L.color;
      const s = 18 * U * (0.75 + 0.25 * (1 - k));
      petalPath(ctx, s); ctx.fill();
      ctx.shadowBlur = 0; ctx.fillStyle = "rgba(255,255,255,0.85)";
      petalPath(ctx, s * 0.45); ctx.fill();
      ctx.restore();
    }
  }
  function drawCore(b) {
    const r = R_CORE() * (1 + beatPulse * 0.12 + b * 0.1);
    ctx.save();
    ctx.shadowColor = "#ff8ac4"; ctx.shadowBlur = 30 + beatPulse * 30;
    const g = ctx.createRadialGradient(CX, CY - r * 0.3, r * 0.1, CX, CY, r);
    g.addColorStop(0, "#fff4fb"); g.addColorStop(0.45, "#ff9fd0"); g.addColorStop(1, "#b0418a");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(CX, CY, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // ring
    ctx.strokeStyle = `rgba(255,220,240,${0.25 + beatPulse * 0.35})`; ctx.lineWidth = 1.5 * U;
    ctx.beginPath(); ctx.arc(CX, CY, R_HIT(), 0, Math.PI * 2); ctx.stroke();
    // combo
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#3a0d2c";
    ctx.font = `bold ${Math.round(26 * U)}px "Trebuchet MS", sans-serif`;
    ctx.fillText(combo > 0 ? String(combo) : "♪", CX, CY - 3 * U);
    if (combo > 1) { ctx.font = `bold ${Math.round(10 * U)}px "Trebuchet MS", sans-serif`; ctx.fillText("COMBO", CX, CY + 18 * U); }
  }
  function drawFx() {
    for (const r of rings) {
      ctx.strokeStyle = r.color; ctx.globalAlpha = 1 - r.t / 0.35; ctx.lineWidth = 3 * U;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke();
    }
    for (const p of particles) {
      ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const p of popups) {
      const life = p.banner ? 1.6 : 0.6;
      const k = p.t / life;
      ctx.globalAlpha = 1 - Math.pow(k, 3);
      const sc = p.big ? 1 + 0.25 * (1 - easeOut(Math.min(1, p.t * 6))) : 1;
      ctx.font = `bold ${Math.round((p.banner ? 26 : p.big ? 20 : 16) * U * sc)}px "Trebuchet MS", sans-serif`;
      ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 12;
      const dy = p.banner ? 0 : -28 * U - 26 * U * easeOut(Math.min(1, k * 1.5));
      ctx.fillText(p.text, p.x, p.y + dy);
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
  }
  function accuracy() {
    const judged = counts.perfect + counts.great + counts.good + counts.miss;
    if (!judged) return 100;
    return (100 * (counts.perfect * 300 + counts.great * 200 + counts.good * 100)) / (judged * 300);
  }
  function drawHud() {
    const pad = 18 * U;
    ctx.textBaseline = "top";
    ctx.fillStyle = "#f4ecff"; ctx.textAlign = "left";
    ctx.font = `bold ${Math.round(28 * U)}px "Trebuchet MS", sans-serif`;
    ctx.fillText(score.toLocaleString("en-US"), pad, pad);
    ctx.font = `${Math.round(13 * U)}px "Trebuchet MS", sans-serif`; ctx.fillStyle = "#b9a8e6";
    ctx.fillText(`${MODES[mode].label} · ${blooms} blooms`, pad, pad + 34 * U);
    ctx.textAlign = "right"; ctx.fillStyle = "#f4ecff";
    ctx.font = `bold ${Math.round(24 * U)}px "Trebuchet MS", sans-serif`;
    ctx.fillText(accuracy().toFixed(1) + "%", W - pad, pad);
    ctx.font = `${Math.round(13 * U)}px "Trebuchet MS", sans-serif`; ctx.fillStyle = "#b9a8e6";
    ctx.fillText(RECORD ? "Bloom Signal" : "Esc · pause", W - pad, pad + 30 * U);
    // vine progress
    const k = Math.max(0, Math.min(1, songT / chart.duration));
    const y = H - 14 * U, x0 = pad, x1 = W - pad;
    ctx.strokeStyle = "rgba(185,168,230,0.18)"; ctx.lineWidth = 3 * U;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    ctx.strokeStyle = "#7fe3a8"; ctx.beginPath();
    for (let x = x0; x <= x0 + (x1 - x0) * k; x += 4) { const yy = y + Math.sin(x * 0.05) * 2 * U; x === x0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); }
    ctx.stroke();
    ctx.fillStyle = "#ff9fd0"; ctx.beginPath(); ctx.arc(x0 + (x1 - x0) * k, y, 4 * U, 0, 7); ctx.fill();
    // lead-in hint
    if (songT < 0.2 && screen === "play") {
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#f4ecff";
      ctx.font = `bold ${Math.round(18 * U)}px "Trebuchet MS", sans-serif`;
      ctx.fillText(MODES[mode].anyLane ? "Tap any key when a petal reaches the ring" : "Arrows / WASD — or tap the side the petal comes from", CX, CY + R_HIT() + 70 * U);
    }
  }
  function button(x, y, w, h, label, sub, active) {
    ctx.save();
    ctx.fillStyle = active ? "rgba(255,95,162,0.22)" : "rgba(255,255,255,0.06)";
    ctx.strokeStyle = active ? "#ff8ac4" : "rgba(255,255,255,0.25)"; ctx.lineWidth = 2 * U;
    roundRect(x - w / 2, y - h / 2, w, h, 14 * U); ctx.fill(); ctx.stroke();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff"; ctx.font = `bold ${Math.round(20 * U)}px "Trebuchet MS", sans-serif`;
    ctx.fillText(label, x, y - (sub ? 9 * U : 0));
    if (sub) { ctx.fillStyle = "#cdbff5"; ctx.font = `${Math.round(12 * U)}px "Trebuchet MS", sans-serif`; ctx.fillText(sub, x, y + 13 * U); }
    ctx.restore();
    return { x: x - w / 2, y: y - h / 2, w, h };
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  let hit = {};
  function drawTitle(b) {
    // decorative petals orbiting
    for (let i = 0; i < 4; i++) {
      const L = LANES[i], a = L.ang + titleT * 0.4;
      ctx.save(); ctx.translate(CX + Math.cos(a) * 380 * U, CY - 30 * U + Math.sin(a) * 150 * U); ctx.rotate(a + Math.PI / 2);
      ctx.shadowColor = L.color; ctx.shadowBlur = 20; ctx.fillStyle = L.color; petalPath(ctx, 16 * U); ctx.fill(); ctx.restore();
    }
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.save();
    ctx.shadowColor = "#ff5fa2"; ctx.shadowBlur = 30;
    ctx.fillStyle = "#fff"; ctx.font = `bold ${Math.round(64 * U)}px "Trebuchet MS", sans-serif`;
    ctx.fillText("BLOOM SIGNAL", CX, CY - 40 * U);
    ctx.restore();
    ctx.fillStyle = "#d8c9ff"; ctx.font = `${Math.round(18 * U)}px "Trebuchet MS", sans-serif`;
    ctx.fillText("Catch the beat. Every hit grows a flower.", CX, CY + 8 * U);
    const by = CY + 100 * U, bw = 250 * U, bh = 64 * U;
    hit.chill = button(CX - 140 * U, by, bw, bh, MODES.chill.label, MODES.chill.sub, mode === "chill");
    hit.bloom = button(CX + 140 * U, by, bw, bh, MODES.bloom.label, MODES.bloom.sub, mode === "bloom");
    const blink = 0.55 + 0.45 * Math.sin(titleT * 4);
    ctx.globalAlpha = blink; ctx.fillStyle = "#fff"; ctx.font = `bold ${Math.round(18 * U)}px "Trebuchet MS", sans-serif`;
    ctx.fillText(window.SONG_B64 ? "PRESS ENTER / SPACE OR TAP TO START" : "LOADING…", CX, by + 70 * U);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#8f80bd"; ctx.font = `${Math.round(13 * U)}px "Trebuchet MS", sans-serif`;
    const best = Number((store && store.getItem("bs-best-" + mode)) || 0);
    ctx.fillText(`best ${best.toLocaleString("en-US")}  ·  audio offset ${userOffset > 0 ? "+" : ""}${userOffset} ms  ([ and ] to adjust)  ·  ← → to pick mode`, CX, by + 104 * U);
    ctx.fillText("Music: Suno · Sound effects & voice: ElevenLabs · Code: built with Claude", CX, H - 24 * U);
  }
  function drawPause() {
    ctx.fillStyle = "rgba(5,4,11,0.72)"; ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
    ctx.font = `bold ${Math.round(42 * U)}px "Trebuchet MS", sans-serif`; ctx.fillText("PAUSED", CX, CY - 60 * U);
    hit.resume = button(CX, CY + 10 * U, 240 * U, 54 * U, "RESUME", "Esc / Enter", true);
    hit.quit = button(CX, CY + 80 * U, 240 * U, 54 * U, "QUIT TO TITLE", "Q", false);
  }
  function rank() {
    const a = accuracy();
    if (counts.miss === 0 && a >= 97) return { r: "S+", c: "#fff3a8" };
    return a >= 95 ? { r: "S", c: "#fff3a8" } : a >= 88 ? { r: "A", c: "#9fffe0" } : a >= 75 ? { r: "B", c: "#b9c8ff" } : { r: "C", c: "#ff9fd0" };
  }
  function drawResults() {
    // first let the garden breathe, then slide the score card in
    const reveal = Math.min(1, resultsAt / 0.8);
    ctx.save(); ctx.globalAlpha = reveal * Math.max(0, 1 - Math.max(0, resultsAt - 2.2) / 0.5);
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff"; ctx.shadowColor = "#ff5fa2"; ctx.shadowBlur = 24;
    ctx.font = `bold ${Math.round(40 * U)}px "Trebuchet MS", sans-serif`; ctx.fillText("YOUR GARDEN", CX, CY - 10 * U);
    ctx.font = `${Math.round(18 * U)}px "Trebuchet MS", sans-serif`; ctx.fillStyle = "#ffd6f0"; ctx.fillText(`${blooms} blooms`, CX, CY + 28 * U);
    ctx.restore();
    const k = Math.max(0, Math.min(1, (resultsAt - 2.3) / 0.5));
    if (k <= 0) return;
    const t = easeOut(k);
    ctx.fillStyle = `rgba(5,4,11,${0.35 * t})`; ctx.fillRect(-20, -20, W + 40, H + 40);
    const pw = 420 * U, ph = 330 * U, px = CX - pw / 2, py = CY - ph / 2;
    ctx.save(); ctx.globalAlpha = t;
    ctx.fillStyle = "rgba(20,14,42,0.86)"; ctx.strokeStyle = "rgba(255,159,208,0.5)"; ctx.lineWidth = 2 * U;
    roundRect(px, py, pw, ph, 22 * U); ctx.fill(); ctx.stroke();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const R = rank();
    ctx.shadowColor = R.c; ctx.shadowBlur = 24; ctx.fillStyle = R.c;
    ctx.font = `bold ${Math.round(78 * U)}px "Trebuchet MS", sans-serif`; ctx.fillText(R.r, CX, py + 66 * U);
    ctx.shadowBlur = 0; ctx.fillStyle = "#fff";
    ctx.font = `bold ${Math.round(30 * U)}px "Trebuchet MS", sans-serif`; ctx.fillText(score.toLocaleString("en-US"), CX, py + 130 * U);
    ctx.font = `${Math.round(15 * U)}px "Trebuchet MS", sans-serif`; ctx.fillStyle = "#d8c9ff";
    ctx.fillText(`${accuracy().toFixed(2)}%  ·  max combo ${maxCombo}  ·  ${blooms} blooms`, CX, py + 166 * U);
    ctx.fillText(`perfect ${counts.perfect}   great ${counts.great}   good ${counts.good}   miss ${counts.miss}`, CX, py + 192 * U);
    ctx.fillStyle = "#ffb8dc"; ctx.font = `italic ${Math.round(14 * U)}px "Trebuchet MS", sans-serif`;
    ctx.fillText(counts.miss === 0 ? "Full bloom. Not a single signal lost." : "No two gardens grow the same.", CX, py + 220 * U);
    ctx.restore();
    if (!RECORD && k >= 1) {
      hit.retry = button(CX - 105 * U, py + ph - 48 * U, 180 * U, 50 * U, "RETRY", "Enter", true);
      hit.save = button(CX + 105 * U, py + ph - 48 * U, 180 * U, 50 * U, "SAVE GARDEN", "S", false);
      ctx.textAlign = "center"; ctx.fillStyle = "#8f80bd"; ctx.font = `${Math.round(12 * U)}px "Trebuchet MS", sans-serif`;
      ctx.fillText("Esc · title", CX, py + ph + 18 * U);
    }
  }

  function saveGarden() {
    const c = document.createElement("canvas"); c.width = cv.width; c.height = cv.height;
    const x = c.getContext("2d");
    x.drawImage(bg, 0, 0); x.drawImage(garden, 0, 0);
    x.setTransform(DPR, 0, 0, DPR, 0, 0);
    x.textAlign = "center"; x.fillStyle = "#fff"; x.font = `bold ${Math.round(28 * U)}px "Trebuchet MS", sans-serif`;
    x.fillText("BLOOM SIGNAL", CX, CY - 8 * U);
    x.font = `${Math.round(15 * U)}px "Trebuchet MS", sans-serif`; x.fillStyle = "#ffd6f0";
    x.fillText(`${blooms} blooms · ${score.toLocaleString("en-US")} · rank ${rank().r}`, CX, CY + 20 * U);
    const a = document.createElement("a"); a.download = "my-bloom-signal-garden.png"; a.href = c.toDataURL("image/png"); a.click();
  }

  // ---------- input ----------
  const inRect = (r, x, y) => r && x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h;
  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    const c = e.code;
    if (screen === "title") {
      if (c === "ArrowLeft" || c === "ArrowRight" || c === "Tab") { mode = mode === "chill" ? "bloom" : "chill"; store && store.setItem("bs-mode", mode); e.preventDefault(); return; }
      if (c === "BracketLeft" || c === "BracketRight") { userOffset += c === "BracketLeft" ? -10 : 10; store && store.setItem("bs-offset", String(userOffset)); return; }
      if (c === "Enter" || c === "Space") { e.preventDefault(); startRun(); }
      return;
    }
    if (screen === "play") {
      if (c === "Escape" || c === "KeyP") { pause(); return; }
      for (let l = 0; l < 4; l++) if (LANES[l].keys.includes(c)) { e.preventDefault(); laneInput(l); return; }
      if (MODES[mode].anyLane && (c === "Space" || c.startsWith("Key") || c === "Enter")) { e.preventDefault(); laneInput(0); }
      return;
    }
    if (screen === "pause") { if (c === "Escape" || c === "Enter" || c === "Space") resume(); else if (c === "KeyQ") quitToTitle(); return; }
    if (screen === "results") {
      if (resultsAt < 2.8) return;
      if (c === "Enter" || c === "Space") startRun();
      else if (c === "KeyS") saveGarden();
      else if (c === "Escape") quitToTitle();
    }
  });
  cv.addEventListener("pointerdown", (e) => {
    const x = e.clientX, y = e.clientY;
    if (screen === "title") {
      if (inRect(hit.chill, x, y)) { mode = "chill"; store && store.setItem("bs-mode", mode); return; }
      if (inRect(hit.bloom, x, y)) { mode = "bloom"; store && store.setItem("bs-mode", mode); return; }
      startRun(); return;
    }
    if (screen === "play") {
      if (MODES[mode].anyLane) { laneInput(0); return; }
      const a = Math.atan2(y - CY, x - CX);
      let best = 0, bd = 9;
      for (let l = 0; l < 4; l++) { let d = Math.abs(Math.atan2(Math.sin(a - LANES[l].ang), Math.cos(a - LANES[l].ang))); if (d < bd) { bd = d; best = l; } }
      laneInput(best); return;
    }
    if (screen === "pause") { if (inRect(hit.quit, x, y)) quitToTitle(); else resume(); return; }
    if (screen === "results") {
      if (resultsAt < 2.8) return;
      if (inRect(hit.save, x, y)) saveGarden();
      else if (inRect(hit.retry, x, y)) startRun();
    }
  });
  window.addEventListener("blur", pause);
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  window.addEventListener("resize", resize);

  // ---------- loop ----------
  function frame(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
    update(dt); draw();
    requestAnimationFrame(frame);
  }

  resize();
  document.getElementById("loading").remove();
  if (RECORD) {
    // Deterministic stepping for the gameplay video: window.__rec.step(dt) advances one frame.
    window.__rec = {
      title(t) { screen = "title"; titleT = t; draw(); },
      start() { mode = params.get("mode") || "bloom"; resetRun(); screen = "play"; recClock = -1.0; },
      step(dt) { recClock += dt; update(dt); draw(); return { t: recClock, screen }; },
      shot() { return cv.toDataURL("image/jpeg", 0.88); },
      events() { return recEvents; },
      setScreen(s) { screen = s; },
    };
  } else {
    requestAnimationFrame(frame);
  }
})();
