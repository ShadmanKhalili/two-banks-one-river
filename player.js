/* Two banks, one river: a small slide player.
   One camera moves over one map. Shapes that appear on two slides travel between them.
   Units: "map" is the 6400 x 3600 drawing, "slide" is 1333.33 x 750, "screen" is pixels. */
(() => {
  "use strict";
  const { slides, fields, marks, lent } = window.DECK;
  const SW = 1333.33, SH = 750, SUN = "#F4C430", DEEP = "#0A3642";
  const $ = (q, el = document) => el.querySelector(q);
  const root = document.documentElement, canvas = $("#art"), ctx = canvas.getContext("2d"), stage = $("#stage");
  const sections = [...document.querySelectorAll(".slide")], live = $("#live"), count = $("#count");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  root.classList.add("js");

  /* ---------- scene ---------- */
  // The cow's face lives on the map, at the muzzle of the cow in the yellow field. Slide 5 is simply a very close view of it.
  const MUZZLE = [1934, 2609.6], NOSE = [1192, 640], CLOSE_W = 60, FACE_K = CLOSE_W / 1600;
  slides[4].cam = [MUZZLE[0] - NOSE[0] * FACE_K, MUZZLE[1] - NOSE[1] * FACE_K, CLOSE_W];
  slides[5].cam = slides[4].cam;
  const HERD = (() => { const { b } = slides[3].cow, [x, y, w] = slides[3].cam, k = w / SW; return [x + b[0] * k, y + b[1] * k, b[2] * k, b[3] * k]; })();
  const onNose = i => i === 4 || i === 5;                    // fields sit on the nose on slides 5 and 6
  // On tall screens the picture sits above the words. These are the parts of each slide it shows: centre x, centre y, width.
  const FOCUS = [[667, 300, 900], [430, 330, 860], [935, 330, 760], [390, 385, 560], [993, 372, 800], [568, 122, 330], [667, 360, 1130], [650, 292, 1200], [667, 375, 800], [667, 400, 1180], [667, 375, 1500]];

  const lerp = (a, b, t) => a + (b - a) * t, clamp = t => t < 0 ? 0 : t > 1 ? 1 : t;
  const part = (t, a, b) => clamp((t - a) / (b - a));
  const inOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, out = t => 1 - Math.pow(1 - t, 4);
  const mid = r => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
  const middles = fields.map(mid), markMid = marks.map(mid);

  // Smooth zoom and pan between two cameras (van Wijk and Nuij, 2003)
  function flight(a, b) {
    const ha = 9 / 32, hb = ha, ax = a[0] + a[2] / 2, ay = a[1] + a[2] * ha, bx = b[0] + b[2] / 2, by = b[1] + b[2] * hb, w0 = a[2], w1 = b[2], dx = bx - ax, dy = by - ay, d2 = dx * dx + dy * dy, r = 1.25;
    const cam = (cx, cy, w) => [cx - w / 2, cy - w * ha, w];
    if (d2 < 1) { const S = Math.log(w1 / w0); return { len: Math.abs(S) / r, at: t => { const w = w0 * Math.exp(S * t), q = Math.abs(w1 - w0) < 1e-6 ? t : (w - w0) / (w1 - w0); return cam(lerp(ax, bx, q), lerp(ay, by, q), w); } }; }
    const d = Math.sqrt(d2), r2 = r * r, r4 = r2 * r2, b0 = (w1 * w1 - w0 * w0 + r4 * d2) / (2 * w0 * r2 * d), b1 = (w1 * w1 - w0 * w0 - r4 * d2) / (2 * w1 * r2 * d), r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), S = (r1 - r0) / r;
    return { len: Math.abs(S), at: t => { const s = t * S, c = Math.cosh(r0), u = w0 / (r2 * d) * (c * Math.tanh(r * s + r0) - Math.sinh(r0)); return cam(ax + u * dx, ay + u * dy, w0 * c / Math.cosh(r * s + r0)); } };
  }

  /* ---------- pictures ---------- */
  const small = Math.max(screen.width, screen.height) * Math.min(devicePixelRatio || 1, 2) < 1500;
  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => { const done = () => ok(i); setTimeout(done, 700); i.decode().then(done, done); }; i.onerror = no; i.src = src; });
  const raster = (img, w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(img, 0, 0, w, h); return c; };
  const keep = img => window.createImageBitmap ? createImageBitmap(img).catch(() => img) : img;       // decoded once, so nothing is decoded in mid-flight
  const pics = {};
  // The light map comes first and the sharp one replaces it. If a picture is late or never comes, the shapes are drawn without it.
  const get = (name, src, fit = keep) => load(src).then(fit).then(p => { pics[name] = p; warm(p); if (started && T === 1) draw(); });
  const warm = p => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = .004; ctx.drawImage(p, 0, 0, 40, 24); ctx.restore(); };
  const first5 = Promise.allSettled([get("half", "assets/map-small.webp"), get("close", "assets/close.webp"), get("boat", "assets/boat.webp"), get("herd", "assets/herd.svg", i => raster(i, 1600, 900)), get("face", "assets/face.svg", i => raster(i, 2400, 1488))]);
  const ready = Promise.race([first5, new Promise(ok => setTimeout(ok, 5000))]);
  if (!small) first5.then(() => get("map", "assets/map.webp")).catch(() => {});

  /* ---------- view: slide units to pixels ---------- */
  let vw = 0, vh = 0, dpr = 1, tall = false;
  function viewFor(i) {
    if (tall) { const [x, y, w] = FOCUS[i], s = Math.min(vw / w, vh / (w * .72)); return [vw / 2 - x * s, vh / 2 - y * s, s]; }
    const bar = 52, s = Math.min(vw / SW, (vh - bar) / SH), spare = vh - bar - SH * s; return [(vw - SW * s) / 2, i ? spare / 2 : Math.min(spare, Math.max(spare / 2, spare + bar - 130 * s)), s];   // the cover sits low, so its islands are not mirrored below
  }
  function resize() {
    const side = innerHeight < 480 && innerWidth > innerHeight; tall = side || innerWidth / innerHeight < 1.22; root.classList.toggle("tall", tall); root.classList.toggle("side", side);
    const box = canvas.parentElement.getBoundingClientRect(); vw = box.width; vh = box.height; dpr = Math.min(devicePixelRatio || 1, 2, 2880 / vw);
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    place(); draw();
  }
  function place() { const v = viewFor(now); stage.style.transform = tall ? "none" : `translate(${v[0]}px,${v[1]}px) scale(${v[2]})`; }

  /* ---------- drawing ---------- */
  let now = 0, from = 0, T = 1, V = [0, 0, 1], C = slides[0].cam, extra = 1;
  const mx = x => V[0] + (x - C[0]) * SW / C[2] * V[2], my = y => V[1] + (y - C[1]) * SW / C[2] * V[2], mk = () => SW / C[2] * V[2];
  const sx = x => V[0] + x * V[2], sy = y => V[1] + y * V[2];
  function shape(rings, X, Y, closed = true) { ctx.beginPath(); for (const r of rings) { r.forEach((p, i) => i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))); if (closed) ctx.closePath(); } }

  const pic = (p, ...at) => { if (p) ctx.drawImage(p, ...at); };
  function drawMap() {
    const k = mk(), W = 6400 * k, H = 3600 * k, X = mx(0), Y = my(0), im = k * dpr <= .5 && pics.half || pics.map || pics.half, q = im ? im.width / 6400 : 1; if (!im) return;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {                 // mirrored copies, so a wide window never meets an edge
      const x = X + i * W, y = Y + j * H, l = Math.max(0, x), t = Math.max(0, y), r = Math.min(vw, x + W), b = Math.min(vh, y + H); if (r <= l || b <= t) continue;
      let u0 = (l - x) / k, u1 = (r - x) / k, v0 = (t - y) / k, v1 = (b - y) / k; ctx.save(); ctx.translate(l, t);
      if (i) { ctx.translate(r - l, 0); ctx.scale(-1, 1); [u0, u1] = [6400 - u1, 6400 - u0]; } if (j) { ctx.translate(0, b - t); ctx.scale(1, -1); [v0, v1] = [3600 - v1, 3600 - v0]; }
      ctx.drawImage(im, u0 * q, v0 * q, (u1 - u0) * q, (v1 - v0) * q, 0, 0, r - l + .6, b - t + .6); ctx.restore();
    }
  }
  // Planks are laid one by one from both banks towards the gap
  const SPAN = { 1: [0, 900, 1], 5: [0, 900, -1], 2: [700, 1600, 1], 4: [700, 1600, -1] };
  function part8(o) {
    const n = +(o.n.match(/span (\d)/) || [])[1], ms = extra * 2700; if (!n) return { a: part(ms, 1800, 2500) };
    const [a, b, dir] = SPAN[n], p = part(ms, a, b); return /shadow/.test(o.n) ? { a: p } : { a: 1, p, dir };
  }
  function drawItem(o, a, i) {
    if (a <= 0 || tall && o.n === "page") return; let rings = o.p, clip = null, grow = 1;
    if (o.full) { ctx.globalAlpha = a * o.a; ctx.fillStyle = o.fill; ctx.fillRect(0, 0, vw, vh); return; }
    if (i === 7 && i === now) {
      const q = part8(o); a *= q.a;
      if (q.p !== undefined) { if (o.fill) { const n = Math.ceil(rings.length * q.p); rings = q.dir > 0 ? rings.slice(0, n) : rings.slice(rings.length - n); } else clip = q; }
    }
    if (i === 6 && i === now && o.n === "route") grow = extra;
    if (i === 6 && i === now && o.n === "way back") a *= part(extra, .7, 1);
    if (!rings.length || a <= 0) return; ctx.save(); ctx.globalAlpha = a;
    if (clip) { const xs = rings[0].map(p => p[0]), l = Math.min(...xs), w = Math.max(...xs) - l; ctx.beginPath(); ctx.rect(sx(clip.dir > 0 ? l : l + w * (1 - clip.p)), 0, w * clip.p * V[2], vh); ctx.clip(); }
    if (grow < 1) { const xs = rings.flat().map(p => p[0]), l = Math.min(...xs) - 8, w = Math.max(...xs) - l + 8; ctx.beginPath(); ctx.rect(sx(l), 0, w * grow * V[2], vh); ctx.clip(); }
    if (o.n === "furrows") rings = rings.map(r => [[-900, r[0][1]], ...r, [2300, r[r.length - 1][1]]]);
    if (o.n.startsWith("neighbour")) rings = rings.map(r => r.map(([x, y]) => [x < 0 ? -1200 : x > SW ? 2600 : x, y > SH ? 1400 : y]));
    shape(rings, sx, sy, !!o.closed);
    if (o.fill) { ctx.globalAlpha = a * o.a; ctx.fillStyle = o.fill; if (o.n === "page") { ctx.shadowColor = "rgba(2,13,9,.55)"; ctx.shadowBlur = 26 * V[2] * dpr; ctx.shadowOffsetX = 7 * V[2] * dpr; ctx.shadowOffsetY = -7 * V[2] * dpr; } ctx.fill(); ctx.shadowColor = "transparent"; ctx.globalAlpha = a; }
    if (o.line) {
      ctx.strokeStyle = o.line; ctx.lineWidth = Math.max(.75, o.lw * V[2]); ctx.lineJoin = ctx.lineCap = "round"; const u = ctx.lineWidth;
      if (o.dash) { ctx.lineCap = "butt"; ctx.setLineDash(o.dash === "dash" ? [u * 4, u * 3] : [u * 3, u * 1.6]); } ctx.stroke(); ctx.setLineDash([]);
      if (o.arrow) { const r = rings[0], e = r[r.length - 1], d = r[r.length - 3], g = Math.atan2(sy(e[1]) - sy(d[1]), sx(e[0]) - sx(d[0])), z = 10 * V[2]; ctx.translate(sx(e[0]), sy(e[1])); ctx.rotate(g); ctx.beginPath(); ctx.moveTo(z * .4, 0); ctx.lineTo(-z, -z * .6); ctx.lineTo(-z, z * .6); ctx.closePath(); ctx.fillStyle = o.line; ctx.fill(); }
    }
    ctx.restore();
  }

  function draw() {
    const A = slides[from], B = slides[now], t = T, f = from, n = now, dive = f + n === 7 && Math.abs(f - n) === 1;
    const fly = path.at(inOut(t)); C = fly; const va = viewFor(f), vb = viewFor(n), e = inOut(t); V = va.map((x, i) => lerp(x, vb[i], e));
    const gone = 1 - part(t, 0, .34), come = part(t, dive ? .5 : .42, dive ? .8 : .8);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = DEEP; ctx.fillRect(0, 0, vw, vh); drawMap();
    // sharper drawing of the yellow field's corner, once the camera is close
    const near = 1 - part(C[2], 900, 1700), k = mk(); if (near > 0) { ctx.globalAlpha = near; pic(pics.close, mx(1648), my(2389.8), 780 * k, 438.75 * k); }
    // town blocks that have been lent, lit from the river inwards
    const la = A.lent || 0, lb = B.lent || 0; if (la || lb) lent.forEach((r, i) => { const w = la === lb ? la : lerp(la, lb, out(part(t, .45 + i * .014, .7 + i * .014))); if (w > .004) { ctx.globalAlpha = w; ctx.fillStyle = SUN; shape([r], mx, my); ctx.fill(); } });
    // the yellow field and the cow
    const pa = A.plot && A.plot.u === "m" ? A.plot.a : 0, pb = B.plot && B.plot.u === "m" ? B.plot.a : 0, pl = lerp(pa, pb, e), src = [A, B].find(s => s.plot && s.plot.u === "m"); if (pl > .004) { ctx.globalAlpha = pl; ctx.fillStyle = SUN; shape([src.plot.p], mx, my); ctx.fill(); }
    const cow = i => i === 3 ? 1 : 0, ha = dive ? (n === 4 ? 1 - part(t, .44, .62) : part(t, .38, .56)) : lerp(cow(f), cow(n), n === 3 ? part(t, .3, .6) : part(t, 0, .5)); if (ha > .004) { ctx.globalAlpha = ha; pic(pics.herd, mx(HERD[0]), my(HERD[1]), HERD[2] * k, HERD[3] * k); }
    // the boat
    const ba = A.boat, bb = B.boat; if (ba || bb) { const p = ba || bb, q = bb || ba, w = ba && bb ? 1 : ba ? gone : part(t, .5, .9), L = lerp(p.w, q.w, e) * k; ctx.save(); ctx.globalAlpha = w; ctx.translate(mx(lerp(p.x, q.x, e)), my(lerp(p.y, q.y, e))); ctx.rotate(lerp(p.r, q.r, e) * Math.PI / 180); pic(pics.boat, -L / 2, -L * .2, L, L * .4); ctx.restore(); }
    // slide backgrounds: when both slides have one, cross over without a flash of map
    const ua = A.under, ub = B.under, both = ua[0] && ub[0] && ua[0].full && ub[0].full;
    if (f !== n || t < 1) for (const o of ua) drawItem(o, both && o.full ? 1 : dive ? 1 - part(t, .35, .7) : gone, f);
    for (const o of ub) drawItem(o, f === n ? 1 : both && o.full ? part(t, 0, .6) : dive ? part(t, .32, .6) : o.n.startsWith("photo") ? part(t, .7, .9) : come, n);
    const ps = [[A, f === n ? 0 : gone], [B, f === n ? 1 : come]]; for (const [s, a] of ps) if (s.plot && s.plot.u === "s" && a > 0) { ctx.globalAlpha = a; ctx.fillStyle = s.plot.fill; shape([s.plot.p], sx, sy); ctx.fill(); }
    // the face: attached to the map on slide 5, an identity photo on slide 6
    const P5 = () => { const c = slides[4].cam, q = SW / (c[2]); return n === 4 && f === 3 || n === 3 ? [(MUZZLE[0] - C[0]) * SW / C[2] - NOSE[0] * FACE_K * SW / C[2], (MUZZLE[1] - C[1]) * SW / C[2] - NOSE[1] * FACE_K * SW / C[2], FACE_K * SW / C[2]] : [0, 0, FACE_K * q]; };
    const card = slides[5].cow, cs = card.b[2] / (card.crop[2] * 1600), P6 = [card.b[0] - card.crop[0] * 1600 * cs, card.b[1] - card.crop[1] * 900 * cs, cs];
    const onA = f === 4 ? 0 : f === 5 ? 1 : null, onB = n === 4 ? 0 : n === 5 ? 1 : null;
    if (onA !== null || onB !== null) {
      const u = onA === null ? onB : onB === null ? onA : lerp(onA, onB, e), p5 = P5(), p = [0, 1, 2].map(i => i < 2 ? lerp(p5[i], P6[i], u) : lerp(p5[2], P6[2], u));
      const a = onA !== null && onB !== null ? 1 : dive ? (n === 4 ? part(t, .46, .68) : 1 - part(t, .32, .54)) : onB !== null ? come : gone;
      ctx.save(); ctx.globalAlpha = a; if (u > 0) { const [x, y, w, h] = card.b, q = Math.pow(u, 3), l = lerp(-300, x, q), T0 = lerp(-300, y, q), r = lerp(SW + 300, x + w, q), b = lerp(SH + 300, y + h, q); ctx.beginPath(); ctx.rect(sx(l), sy(T0), (r - l) * V[2], (b - T0) * V[2]); ctx.clip(); }
      pic(pics.face, sx(p[0] + 200 * p[2]), sy(p[1] - 300 * p[2]), 2000 * p[2] * V[2], 1240 * p[2] * V[2]); ctx.restore();
    }
    // the 63 fields: on the map, on the nose, or on the way
    const ca = A.cam, cb = B.cam, nose = (i, p) => i === 5 ? [P6[0] + p[0] * 1.2 * P6[2], P6[1] + p[1] * 1.2 * P6[2]] : p, at = (c, p) => [(p[0] - c[0]) * SW / c[2], (p[1] - c[1]) * SW / c[2]];
    const al = (s, i) => Array.isArray(s.fa) ? s.fa[i] : s.fa;
    ctx.fillStyle = SUN;
    for (let i = 0; i < 63; i++) {
      const hf = onNose(f), hn = onNose(n), order = i / 63; let a, pts;
      if (hf === hn && !hf) {
        const d = clamp((middles[i][0] - 300) / 1700); a = lerp(al(A, i), al(B, i), f === n ? 1 : al(B, i) > al(A, i) ? out(part(t, .5 + (1 - d) * .28, .72 + (1 - d) * .28)) : part(t, 0, .4)); if (a < .004) continue;
        ctx.globalAlpha = a; shape([fields[i]], mx, my); ctx.fill(); continue;
      }
      if (hf === hn) { const u = e; pts = marks[i].map(p => { const x = nose(f, p), y = nose(n, p); return [lerp(x[0], y[0], u), lerp(x[1], y[1], u)]; }); a = .92; }
      else {
        // one field, one mark: each sets off in turn and travels on a shallow curve
        const toNose = hn, late = toNose ? .2 + order * .2 : order * .12, u = inOut(part(t, late, late + (toNose ? .58 : .62))), g = toNose ? u : 1 - u, cm = toNose ? ca : cb, ni = toNose ? n : f, m0 = at(cm, middles[i]), m1 = nose(ni, markMid[i]);
        const bend = Math.sin(Math.PI * g) * .16, dx = m1[0] - m0[0], dy = m1[1] - m0[1], z = Math.pow(g, .8);
        const c = [lerp(m0[0], m1[0], g) - dy * bend, lerp(m0[1], m1[1], g) + dx * bend];
        pts = fields[i].map((p, j) => { const q = at(cm, p), r = nose(ni, marks[i][j]); return [c[0] + lerp(q[0] - m0[0], r[0] - m1[0], z), c[1] + lerp(q[1] - m0[1], r[1] - m1[1], z)]; });
        a = lerp(Math.max(al(toNose ? A : B, i), toNose ? part(t, .1, .3) * .86 : 0), .92, g);
      }
      ctx.globalAlpha = a; shape([pts], sx, sy); ctx.fill();
    }
    if (f !== n || t < 1) for (const o of A.over) drawItem(o, gone, f);
    for (const o of B.over) drawItem(o, f === n ? 1 : n === 7 ? part(t, .6, .8) : come, n);
    ctx.globalAlpha = 1;
  }

  /* ---------- moving between slides ---------- */
  let path = flight(slides[0].cam, slides[0].cam), raf = 0, guard = 0, started = false, calmed = false;
  const AFTER = { 6: 1500, 7: 2700 };                            // slides that go on drawing after the camera stops
  function show(i, moving) {
    place();
    sections.forEach((s, j) => { const on = i === j; s.classList.toggle("on", on); s.inert = !on; if (on) s.classList.toggle("fresh", moving); });
    count.textContent = `${i + 1} of ${slides.length}`; $("#prev").disabled = i === 0; $("#next").disabled = i === slides.length - 1;
    const h = $("h1,h2", sections[i]); live.textContent = `Slide ${i + 1} of ${slides.length}. ${h ? h.innerText.replace(/\s+/g, " ") : ""}`; $("#words").scrollTop = 0;
    history.replaceState(null, "", i ? `#${i + 1}` : location.pathname + location.search);
  }
  function go(i, instant) {
    i = Math.max(0, Math.min(slides.length - 1, i)); if (i === now && started) return; cancelAnimationFrame(raf); clearTimeout(guard); root.classList.remove("hint");
    from = started ? now : i; now = i; path = flight(slides[from].cam, slides[now].cam);
    const step = now - from, calm = instant || calmed; if (calm) { from = now; path = flight(slides[now].cam, slides[now].cam); T = 1; extra = 1; show(now, false); resize(); return; }
    const focal = from + now === 7 && Math.abs(step) === 1, dur = focal ? 3300 : Math.abs(step) > 1 ? 1300 : Math.min(2400, 1500 + path.len * 420), more = step > 0 && AFTER[now] || 0, wait = dur * (focal ? .74 : .6);
    sections.forEach(s => s.classList.remove("on", "fresh")); T = 0; extra = more ? 0 : 1; let t0 = 0, told = false;
    const finish = () => { cancelAnimationFrame(raf); clearTimeout(guard); if (!told) show(now, false); told = true; from = now; path = flight(slides[now].cam, slides[now].cam); T = 1; extra = 1; draw(); };
    guard = setTimeout(finish, dur + more + 900);                 // if the browser stops sending frames, the slide still arrives whole
    const tick = ms => {
      t0 = t0 || ms; const d = ms - t0; T = clamp(d / dur); if (more) extra = clamp((d - dur * .94) / more); if (!told && d >= wait) { told = true; show(now, true); }
      draw(); if (d < dur + (more ? more : 0)) raf = requestAnimationFrame(tick); else finish();
    };
    raf = requestAnimationFrame(tick);
  }
  window.PLAYER = { go, at: (a, b, t, x = 1) => { cancelAnimationFrame(raf); from = a; now = b; path = flight(slides[a].cam, slides[b].cam); T = t; extra = x; draw(); } };

  /* ---------- hands ---------- */
  // Many office computers have animations switched off in Windows, often without anyone choosing it. Nothing moves until the reader
  // presses next, so on those computers the movement plays, and a button that turns it off is in view from the start.
  const mv = $("#motion"), offer = () => { mv.hidden = !still.matches && !calmed; };
  mv.onclick = () => { calmed = !calmed; root.classList.toggle("calm", calmed); mv.textContent = `Movement: ${calmed ? "off" : "on"}`; mv.setAttribute("aria-pressed", String(!calmed)); };
  offer(); still.addEventListener && still.addEventListener("change", offer);
  const next = () => go(now + 1), prev = () => go(now - 1);
  $("#next").onclick = next; $("#prev").onclick = prev;
  addEventListener("keydown", e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return; const onButton = e.target.closest && e.target.closest("a,button");
    if (["ArrowRight", "PageDown", "ArrowDown"].includes(e.key) || (e.key === " " || e.key === "Enter") && !onButton) { if (tall && e.key === "ArrowDown") return; e.preventDefault(); next(); }
    else if (["ArrowLeft", "PageUp", "ArrowUp", "Backspace"].includes(e.key)) { if (tall && e.key === "ArrowUp") return; e.preventDefault(); prev(); }
    else if (e.key === "Home") go(0); else if (e.key === "End") go(slides.length - 1); else if (e.key === "f" || e.key === "F") full();
  });
  $("#show").addEventListener("click", e => { if (tall || e.target.closest("a,button") || String(getSelection())) return; e.clientX < innerWidth * .28 ? prev() : next(); });
  let tx = 0, ty = 0; addEventListener("touchstart", e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
  addEventListener("touchend", e => { const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty; if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.6) dx < 0 ? next() : prev(); }, { passive: true });
  const fb = $("#full"), full = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen && root.requestFullscreen(); if (!root.requestFullscreen) fb.hidden = true; fb.onclick = full;
  addEventListener("resize", resize); addEventListener("hashchange", () => go((parseInt(location.hash.slice(1), 10) || 1) - 1));

  /* ---------- begin ---------- */
  const first = Math.max(0, Math.min(slides.length - 1, (parseInt(location.hash.slice(1), 10) || 1) - 1));
  now = from = first; path = flight(slides[first].cam, slides[first].cam); show(first, false); resize(); started = true;
  if (!first) root.classList.add("hint");
  ready.then(() => { if (T === 1) draw(); root.classList.add("ready"); });
})();
