/* Worlds - the art director's engine. A campaign gets a visual world (surface, colours, lettering, drawn objects, photo
   treatment, movement) and every post, carousel slide and reel frame is composed from it. Posts take the form of real
   things from that world - a price board, a ticket, a letter, a matchbox - instead of sitting in a layout. */
(function () {
  const R = window.NKR, fit0 = R._.fit, { tokens, wrap, C, cover, contain, rr, arch, isCutout, grainLayer, clamp, ease, bubbles, kineticText, subtitle } = R._;
  const { alpha, mix, lum, ink, contrast, rgb, hex } = R.color;
  const NOTO = ", 'Noto Sans Devanagari', 'Noto Sans Tamil', 'Noto Sans Bengali', sans-serif";

  /* Everything a format draws can come alive. With no clock (A = null) a piece is drawn finished, exactly as it will be posted.
     With a clock, each thing arrives the way it would in life: paper lands, handwriting is written, a stamp slams. The same
     pass can also only listen: A.rec collects where the words are (the design check), A.ev what makes a sound. */
  let A = null;
  const at = (q) => 0.12 + q * A.step;
  const live = () => A && !A.rec && A.depth === 0;
  const prog = (q, d) => clamp((A.t - at(q)) / d, 0, 1);
  const sound = (kind, q) => { if (A && A.ev && A.depth === 0) A.ev.push({ kind, t: +at(q).toFixed(2) }); };
  function note(ctx, o, r) { const m = ctx.getTransform(), c = [[o.x, r.top], [o.x + o.w, r.top], [o.x, r.bottom], [o.x + o.w, r.bottom]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]); const xs = c.map((z) => z[0]), ys = c.map((z) => z[1]);
    A.rec.push({ kind: "text", x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), size: r.size, over: r.height - o.h }); }
  function fit(ctx, str, o) {
    if (!A || o.draw === false || !String(str).trim()) return fit0(ctx, str, o);
    if (A.rec) { const r = fit0(ctx, str, o), z = fit0(ctx, str, { ...o, draw: false }); if (String(str).length > 1) note(ctx, { ...o, w: Math.min(o.w, z.wide || o.w), x: o.x + (o.align === "center" ? (o.w - (z.wide || o.w)) / 2 : o.align === "right" ? o.w - (z.wide || o.w) : 0) }, r); return r; }
    if (A.depth) return fit0(ctx, str, o);
    const q = A.q++, hand = /Special Elite|VT323/.test(o.family) || o.family === A.hand, dry = fit0(ctx, str, { ...o, draw: false }), d = hand ? 0.22 + 0.2 * dry.lines : 0.4, v = prog(q, d);
    if (hand) sound(/VT323/.test(o.family) ? "print" : /Elite/.test(o.family) ? "type" : "write", q);
    if (v >= 1) return fit0(ctx, str, o);
    if (v <= 0) return dry;
    ctx.save();
    if (hand) { // written line by line
      const n = v * dry.lines, full = Math.floor(n), lh = dry.height / dry.lines, pad = dry.size * 0.35; ctx.beginPath(); if (full) ctx.rect(o.x - pad, dry.top - pad, o.w + pad * 2, full * lh + pad); ctx.rect(o.x - pad, dry.top + full * lh - (full ? 0 : pad), (o.w + pad * 2) * (n - full), lh + pad * 0.6); ctx.clip();
    } else { ctx.globalAlpha *= ease.out(v); ctx.translate(0, (1 - ease.out(v)) * 26 * (o.size > 60 ? 1.6 : 1)); }
    fit0(ctx, str, o); ctx.restore(); return dry;
  }
  /* several marks that belong together arrive as one */
  function item(k, cx, cy, fn, kind = "pop") {
    if (!live()) { if (A) A.depth++; fn(); if (A) A.depth--; return; }
    const q = A.q++, v = prog(q, 0.42), e = kind === "slam" ? ease.out(v) : ease.back(v); sound(kind === "slam" ? "stamp" : "pop", q); if (v <= 0) { return; }
    const { ctx } = k; ctx.save(); ctx.globalAlpha *= clamp(v * 2.5, 0, 1); ctx.translate(cx, cy); const z = kind === "slam" ? 2 - e : 0.8 + 0.2 * e; ctx.scale(z, z); if (kind === "pop") ctx.translate(0, (1 - e) * 60 * k.u); ctx.translate(-cx, -cy); A.depth++; fn(); A.depth--; ctx.restore();
  }
  function play(k, form, t, dur) { // one frame of a piece at time t
    const key = `${k.s.id}|${form}|${k.s.title}|${k.W}x${k.H}`; let n = COUNT.get(key);
    if (n === undefined) { const cv = document.createElement("canvas"); cv.width = k.W; cv.height = k.H; const c2 = { ...k, ctx: cv.getContext("2d") }; A = { t: 1e6, q: 0, step: 0, depth: 0, hand: k.T.hand }; try { F[form].draw(c2); n = A.q; } finally { A = null; } COUNT.set(key, n); }
    A = { t, q: 0, depth: 0, hand: k.T.hand, step: Math.min(0.2, (Math.min(dur, 5) * 0.55) / Math.max(4, n)) };
    try { F[form].draw(k); } finally { A = null; }
  }
  const COUNT = new Map();
  const clock = () => (A && !A.rec ? A.t : 0);

  // ------------------------------------------------------------------ lettering: display + text + hand
  R.TYPE = {
    poster: ["Anton", 400, 1.02, 1, 0, "DM Sans", "Permanent Marker"], signpaint: ["Shrikhand", 400, 1.08, 0, 0, "DM Sans", "Kalam"],
    slab: ["Alfa Slab One", 400, 1.08, 0, 0, "Courier Prime", "Patrick Hand"], typewriter: ["Special Elite", 400, 1.16, 0, 0, "Courier Prime", "Reenie Beanie"],
    news: ["Abril Fatface", 400, 1.04, 0, -0.01, "Newsreader", "Kalam"], deco: ["Limelight", 400, 1.1, 0, 0, "Josefin Sans", "Kalam"],
    mono: ["Space Mono", 700, 1.12, 0, -0.03, "Space Mono", "Caveat"], thermal: ["VT323", 400, 0.95, 1, 0, "VT323", "Caveat"],
    rounded: ["Fredoka", 700, 1.04, 0, -0.01, "Fredoka", "Patrick Hand"], bungee: ["Bungee", 400, 1.05, 1, -0.01, "Barlow Condensed", "Permanent Marker"],
    block: ["Bowlby One", 400, 1.06, 0, -0.01, "Work Sans", "Kalam"], wide: ["Unbounded", 800, 1.1, 0, -0.04, "Unbounded", "Caveat"],
    tall: ["Big Shoulders Display", 900, 0.96, 1, 0, "Barlow Condensed", "Permanent Marker"], soft: ["Fraunces", 800, 1.04, 0, -0.025, "Fraunces", "Caveat"],
    didone: ["DM Serif Display", 400, 1.04, 0, -0.01, "DM Sans", "Caveat"], rozha: ["Rozha One", 400, 1.04, 0, 0, "Mukta", "Kalam"],
    marker: ["Permanent Marker", 400, 1.08, 0, 0, "Patrick Hand", "Permanent Marker"], stencil: ["Saira Stencil One", 400, 1.04, 1, 0, "Saira", "Permanent Marker"],
    geo: ["Righteous", 400, 1.08, 0, 0, "Outfit", "Kalam"], pixel: ["Silkscreen", 400, 1.1, 1, -0.02, "VT323", "Caveat"],
    luxe: ["Cormorant Garamond", 600, 1.0, 0, -0.02, "Josefin Sans", "Caveat"], gloss: ["Gloock", 400, 1.04, 0, -0.015, "Work Sans", "Caveat"],
    chunky: ["Titan One", 400, 1.04, 0, 0, "Fredoka", "Patrick Hand"], western: ["Rye", 400, 1.12, 0, 0, "Courier Prime", "Kalam"],
    swiss: ["Archivo Black", 400, 1.02, 0, -0.02, "Work Sans", "Kalam"], quirk: ["Syne", 800, 1.04, 0, -0.02, "DM Sans", "Caveat"],
    bebas: ["Bebas Neue", 400, 0.98, 1, 0.01, "Barlow Condensed", "Permanent Marker"], plex: ["IBM Plex Mono", 700, 1.12, 0, -0.03, "IBM Plex Mono", "Caveat"],
    yeseva: ["Yeseva One", 400, 1.06, 0, 0, "Josefin Sans", "Kalam"], staat: ["Staatliches", 400, 1.0, 1, 0, "Saira", "Permanent Marker"],
  };
  function type(doc, w) {
    const t = R.TYPE[w.type] || R.TYPE.swiss, o = doc.look.fonts && doc.look.fonts !== "auto" ? R.FONTS[doc.look.fonts] : null, f = !o && w.fonts;
    if (f) return { head: `'${f.head}'`, hw: f.hw, lh: f.lh || (f.caps ? 0.98 : 1.04), caps: !!f.caps, tight: f.track ?? (f.caps ? 0.01 : -0.012), body: `'${f.body}'`, bw: 400, hand: `'${t[6]}'` };
    return { head: o ? o.head : `'${t[0]}'`, hw: o ? o.hw : t[1], lh: o ? (o.caps ? 1.02 : 1.06) : t[2], caps: o ? o.caps : !!t[3], tight: o ? o.tight : t[4], body: o ? o.body : `'${t[5]}'`, bw: 400, hand: `'${t[6]}'` };
  }
  const worldOf = (doc) => (doc.worlds || [])[doc.look.world || 0] || (doc.worlds || [])[0];
  R.world = worldOf;
  R.isWorld = (doc, slide) => !!(doc.worlds || []).length && ((slide && slide.theme) || doc.look.theme) === "world";
  R.loadWorld = function (doc) {
    const w = worldOf(doc); if (!w) return Promise.resolve();
    const t = R.TYPE[w.type] || R.TYPE.swiss, L = (wt, f) => document.fonts.load(`${wt} 60px '${f}'`, "Aa₹").catch(() => {});
    const ac = w.dl && w.dl.accent, f = w.fonts ? [ac ? L(`${ac.italic ? "italic " : ""}${ac.weight}`, ac.family) : null, L(w.fonts.hw, w.fonts.head), L(`italic ${w.fonts.hw}`, w.fonts.head), L(400, w.fonts.body), L(700, w.fonts.body), L(500, w.fonts.body), L(400, "Instrument Serif")] : [];
    return Promise.all([...f, L(t[1], t[0]), L(400, t[5]), L(700, t[5]), L(400, t[6]), L(700, t[6]), L(400, 'Pirata One'), L(400, 'VT323'), L(400, 'Special Elite'), L(400, 'Courier Prime'), document.fonts.load("400 40px 'Noto Sans Devanagari'").catch(() => {})]);
  };

  function rng(str) { let h = 1779033703; for (const ch of String(str)) { h = Math.imul(h ^ ch.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); } return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }

  // ------------------------------------------------------------------ the drawing context
  function K(ctx, W, H, doc, slide, i, n) {
    const c = C(ctx, W, H, doc, slide, i, n), w = worldOf(doc), p = w.pal;
    return { c, ctx, W, H, u: W / 1080, w, T: type(doc, w), paper: p.paper, ink: p.ink, main: p.main, accent: p.accent, second: p.second, s: slide || {}, doc, img: c.img, cut: c.cut,
      logo: c.logo, brand: c.brand, handle: c.handle, r: rng(`${w.name}${(slide || {}).id || i}${(slide || {}).v || 0}`), v: (((slide || {}).v || 0) + i) | 0, m: 76 * (W / 1080), hit: null, i, n, tall: H / W > 1.5 };
  }
  const fg = (bg, k) => { const a = [k.ink, k.paper, "#14110E", "#FBF7EF"].sort((x, y) => contrast(y, bg) - contrast(x, bg)); return contrast(k.ink, bg) > 5 ? k.ink : contrast(k.paper, bg) > 5 ? k.paper : a[0]; };
  const em = (bg, k) => { const f = fg(bg, k); return [k.accent, k.main, k.second].filter((x) => contrast(x, bg) > 3 && contrast(x, f) > 1.25).sort((a, b) => contrast(b, f) - contrast(a, f))[0] || f; };
  // display, text, hand and label lettering
  function D(k, str, b, o = {}) { const bg = o.bg || k.paper, mk = k.w.em === "marker" && !o.plain && o.emBox !== null; return even(k.ctx, str, { family: k.T.head, weight: k.T.hw, caps: k.T.caps, lh: k.T.lh, track: k.T.tight, min: 34 * k.u, size: 150 * k.u, color: fg(bg, k), em: mk ? fg(markBg(k, bg), k) : em(bg, k), emBox: mk ? markBg(k, bg) : null, emItalic: k.w.em === "italic", ...b, ...o }); }
  /* the same words in the same number of lines, but the lines about equal: no single word left alone at the end */
  function even(ctx, str, o) {
    let r = fit(ctx, str, { ...o, draw: false }), w = o.w;
    if (r.lines > 2 && r.least < 0.5 && o.draw !== false) for (const q of [0.94, 0.88, 0.82]) { const t = fit(ctx, str, { ...o, size: r.size * q, draw: false }); if (t.least > 0.58) { o = { ...o, size: r.size * q }; r = t; break; } } // a touch smaller, with better line breaks
    if (r.lines > 1 && r.lines < 7 && r.last < 0.45 && o.draw !== false) for (let q = 0.94; q > 0.55; q -= 0.06) { const t = fit(ctx, str, { ...o, w: o.w * q, draw: false }); if (t.lines !== r.lines || t.size < r.size * 0.999) break; w = o.w * q; if (t.last > 0.5) break; }
    return fit(ctx, str, { ...o, x: o.x + (o.align === "center" ? (o.w - w) / 2 : o.align === "right" ? o.w - w : 0), w });
  }
  const markBg = (k, bg) => [k.accent, k.main, k.second].find((x) => contrast(x, bg) > 1.35) || k.accent;
  function Tx(k, str, b, o = {}) { if (!str || b.h < 31 * k.u) return { bottom: b.y, height: 0, top: b.y }; return fit(k.ctx, String(str).replace(/\*/g, ""), { family: k.T.body, weight: 400, size: 36 * k.u, min: 21 * k.u, lh: 1.36, color: fg(o.bg || k.paper, k), ...b, ...o }); }
  function Hd(k, str, b, o = {}) { if (!str) return { bottom: b.y, height: 0, top: b.y }; return even(k.ctx, String(str), { family: k.T.hand, weight: 400, size: 50 * k.u, min: 26 * k.u, lh: 1.14, color: fg(o.bg || k.paper, k), em: em(o.bg || k.paper, k), ...b, ...o }); }
  function Lb(k, str, x, y, w, o = {}) { if (!str) return 0; return fit(k.ctx, String(str).replace(/\*/g, "").toUpperCase(), { x, y, w, h: 44 * k.u, family: k.T.body, weight: 700, size: (o.size || 25) * k.u, min: 18 * k.u, lh: 1.25, track: 0.13, maxLines: 1, color: o.color || fg(o.bg || k.paper, k), align: o.align }).height; }
  function logoClean(img) { // a logo saved on a white box loses the box
    if (img._clean) return img._clean; const cv = document.createElement("canvas"), w = (cv.width = img.width), h = (cv.height = img.height), g = cv.getContext("2d"); g.drawImage(img, 0, 0);
    try { const d = g.getImageData(0, 0, w, h), px = d.data, at = (x, y) => (y * w + x) * 4, c = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
      const opaque = c.every((i) => px[i + 3] > 250), [r0, g0, b0] = [px[c[0]], px[c[0] + 1], px[c[0] + 2]], same = c.every((i) => Math.abs(px[i] - r0) + Math.abs(px[i + 1] - g0) + Math.abs(px[i + 2] - b0) < 30);
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let i = 0; i < px.length; i += 4) { const bgd = Math.abs(px[i] - r0) + Math.abs(px[i + 1] - g0) + Math.abs(px[i + 2] - b0); if (opaque && same && bgd < 46) px[i + 3] = bgd < 20 ? 0 : Math.min(px[i + 3], (bgd - 20) * 10); if (px[i + 3] > 128) { sr += px[i]; sg += px[i + 1]; sb += px[i + 2]; n++; } }
      g.putImageData(d, 0, 0); cv._tone = n ? hex([sr / n, sg / n, sb / n]) : "#000000";
    } catch (_) { cv._tone = "#000000"; }
    return (img._clean = cv);
  }
  function logoOn(k, bg, color) { // the brand's logo for this background: its own colours where they read, one colour where they don't
    const c = logoClean(k.logo); if (contrast(c._tone, bg) >= 2.4) return c;
    const key = `_t${color}`; if (c[key]) return c[key]; const cv = document.createElement("canvas"); cv.width = c.width; cv.height = c.height; const g = cv.getContext("2d"); g.drawImage(c, 0, 0); g.globalCompositeOperation = "source-in"; g.fillStyle = color; g.fillRect(0, 0, cv.width, cv.height); return (c[key] = cv);
  }
  function brand(k, x, y, h, color, align) {
    if (k.s.logo === false) return;
    const { ctx } = k;
    if (k.logo && k.w.house !== undefined) { const L = logoOn(k, k.under || k.paper, color), s = h / L.height, w = Math.min(L.width * s, h * 4.4), hh = L.height * (w / L.width); ctx.drawImage(L, align === "right" ? x - w : align === "center" ? x - w / 2 : x, y + (h - hh) / 2, w, hh); return; }
    if (k.logo) { const s = h / k.logo.height, w = Math.min(k.logo.width * s, h * 4.4), hh = k.logo.height * (w / k.logo.width); ctx.drawImage(k.logo, align === "right" ? x - w : align === "center" ? x - w / 2 : x, y + (h - hh) / 2, w, hh); return; }
    ctx.save(); ctx.font = `${k.T.hw} ${h * 0.82}px ${k.T.head}${NOTO}`; ctx.fillStyle = color; ctx.textAlign = align || "left"; ctx.fillText(k.T.caps ? k.brand.toUpperCase() : k.brand, x, y + h * 0.8, k.W * 0.5); ctx.restore();
  }
  function cta(k, text, x, y, bg, align) {
    if (!text) return 0;
    const { ctx, u } = k, s = 32 * u, f = fg(bg, k); ctx.save();
    if (live()) { const q = A.q++, v = prog(q, 0.4), cx = align === "center" ? x : align === "right" ? x - 120 * u : x + 120 * u; sound("pop", q); if (v <= 0) { ctx.restore(); return s * 2.2; } const z = ease.back(v); ctx.translate(cx, y + s); ctx.scale(z, z); ctx.translate(-cx, -y - s); }
    ctx.font = `700 ${s}px ${k.T.body}${NOTO}`;
    const w = Math.min(ctx.measureText(text).width + s * 2.2, k.W * 0.6), h = s * 2.2, bx = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    ctx.fillStyle = bg;
    if (k.w.radius !== undefined && k.w.house) rr(ctx, bx, y, w, h, Math.min(h / 2, k.w.radius >= 999 ? h / 2 : k.w.radius * k.u)); else if (k.w.shape === "round") rr(ctx, bx, y, w, h, h / 2); else if (k.w.shape === "torn") torn(k, bx, y, w, h, 4 * u, "lr"); else rr(ctx, bx, y, w, h, k.w.shape === "soft" ? 14 * u : 0);
    ctx.fill(); ctx.fillStyle = f; ctx.textAlign = "center"; ctx.fillText(text, bx + w / 2, y + h * 0.64, w - s); ctx.restore();
    return h;
  }

  // ------------------------------------------------------------------ surfaces
  const tiles = {};
  function tile(name, make, size = 420) { if (!tiles[name]) { const cv = document.createElement("canvas"); cv.width = cv.height = size; make(cv.getContext("2d"), size, rng(name)); tiles[name] = cv; } return tiles[name]; }
  const specks = (dark) => (g, s, r) => { for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${dark},${0.04 + r() * 0.13})`; const z = r() < 0.9 ? 0.6 + r() : 1.5 + r() * 1.6; g.fillRect(r() * s, r() * s, z, z); } };
  const fibres = (g, s, r) => { for (let i = 0; i < 520; i++) { g.strokeStyle = `rgba(${r() < 0.5 ? "60,40,20" : "255,250,240"},${0.04 + r() * 0.1})`; g.lineWidth = 0.5 + r() * 0.8; const x = r() * s, y = r() * s, a = r() * 6.3, l = 6 + r() * 26; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.6 + r() * 6, y + Math.sin(a) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); } };
  const weave = (g, s) => { for (let y = 0; y < s; y += 6) for (let x = 0; x < s; x += 6) { g.fillStyle = (x / 6 + y / 6) % 2 ? "rgba(0,0,0,.09)" : "rgba(255,255,255,.1)"; g.fillRect(x, y, 5, 5); g.fillStyle = "rgba(0,0,0,.05)"; g.fillRect(x, y + 5, 6, 1); } };
  const smudge = (g, s, r) => { for (let i = 0; i < 90; i++) { g.save(); g.translate(r() * s, r() * s); g.rotate(-0.4 + r() * 0.3); g.fillStyle = `rgba(255,255,255,${0.008 + r() * 0.022})`; g.beginPath(); g.ellipse(0, 0, 40 + r() * 110, 8 + r() * 24, 0, 0, 7); g.fill(); g.restore(); } };
  const scratch = (g, s, r) => { for (let i = 0; i < 46; i++) { g.strokeStyle = `rgba(255,255,255,${0.03 + r() * 0.08})`; g.lineWidth = 0.6; const x = r() * s, y = r() * s; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 90, y + (r() - 0.5) * 26); g.stroke(); } };
  function over(k, name, make, mode, a, x, y, w, h) { const { ctx, u } = k; ctx.save(); ctx.globalCompositeOperation = mode; ctx.globalAlpha = a; const p = ctx.createPattern(tile(name, make), "repeat"); p.setTransform && p.setTransform(new DOMMatrix().scale(Math.max(1, u * 1.2))); ctx.fillStyle = p; ctx.fillRect(x, y, w, h); ctx.restore(); }
  function surface(k, name, color, x = 0, y = 0, w = k.W, h = k.H) {
    const { ctx, u } = k, dark = lum(color) < 0.2;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.fillStyle = color; ctx.fillRect(x, y, w, h);
    const line = alpha(fg(color, k), 0.13);
    if (name === "lined") { ctx.strokeStyle = alpha(mix(k.main, "#3366AA", 0.5), 0.35); ctx.lineWidth = 2 * u; for (let yy = y + 150 * u; yy < y + h; yy += 62 * u) { ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); ctx.stroke(); } ctx.strokeStyle = "rgba(214,70,70,.5)"; ctx.beginPath(); ctx.moveTo(x + 110 * u, y); ctx.lineTo(x + 110 * u, y + h); ctx.stroke(); }
    if (name === "grid" || name === "blueprint") { const g = 54 * u; ctx.strokeStyle = name === "blueprint" ? "rgba(255,255,255,.14)" : line; ctx.lineWidth = 1.5 * u; for (let a = x; a < x + w; a += g) { ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(a, y + h); ctx.stroke(); } for (let a = y; a < y + h; a += g) { ctx.beginPath(); ctx.moveTo(x, a); ctx.lineTo(x + w, a); ctx.stroke(); } }
    if (name === "tile") { const g = 135 * u; for (let a = x; a < x + w; a += g) for (let b = y; b < y + h; b += g) { ctx.fillStyle = alpha(dark ? "#fff" : "#000", 0.015 + 0.03 * (((a / g) * 7 + (b / g) * 13) % 3) / 3); ctx.fillRect(a, b, g, g); } ctx.strokeStyle = alpha(dark ? "#000" : "#fff", 0.55); ctx.lineWidth = 5 * u; for (let a = x; a < x + w; a += g) { ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(a, y + h); ctx.stroke(); } for (let a = y; a < y + h; a += g) { ctx.beginPath(); ctx.moveTo(x, a); ctx.lineTo(x + w, a); ctx.stroke(); } }
    if (name === "cork") over(k, "cork", specks("70,35,10"), "multiply", 1, x, y, w, h);
    if (name === "fabric") over(k, "weave", weave, "overlay", 0.9, x, y, w, h);
    if (name === "chalk") { over(k, "smudge", smudge, "screen", 1, x, y, w, h); over(k, "fine", specks("255,255,255"), "screen", 0.35, x, y, w, h); }
    if (name === "kraft") { over(k, "fibre", fibres, "multiply", 0.95, x, y, w, h); over(k, "speck", specks("60,30,10"), "multiply", 0.7, x, y, w, h); }
    if (name === "news") over(k, "speck", specks("40,40,40"), "multiply", 0.85, x, y, w, h);
    if (name === "concrete") { over(k, "speck", specks("30,30,30"), "multiply", 1, x, y, w, h); over(k, "smudge2", smudge, "screen", 1, x, y, w, h); }
    if (name === "enamel") { over(k, "scratch", scratch, "screen", 1, x, y, w, h); const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, "rgba(255,255,255,.16)"); g.addColorStop(0.35, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(0,0,0,.13)"); ctx.fillStyle = g; ctx.fillRect(x, y, w, h); }
    if (["paper", "lined", "grid", "riso"].includes(name)) over(k, "fibre", fibres, dark ? "screen" : "multiply", 0.55, x, y, w, h);
    if (name === "riso") over(k, "speck", specks(dark ? "255,255,255" : "0,0,0"), dark ? "screen" : "multiply", 0.5, x, y, w, h);
    ctx.restore();
  }
  function bg(k, color) { surface(k, k.w.surface, color || k.paper); }
  function finish(k, a = 0.05) { const { ctx } = k; ctx.save(); ctx.globalAlpha = a; ctx.globalCompositeOperation = "overlay"; ctx.fillStyle = ctx.createPattern(grainLayer(), "repeat"); ctx.fillRect(0, 0, k.W, k.H); ctx.restore(); }

  // ------------------------------------------------------------------ drawn objects
  const PATHS = new Map();
  const path = (d) => { if (!PATHS.has(d)) PATHS.set(d, new Path2D(d)); return PATHS.get(d); };
  const motif = (k, j) => k.w.motifs[((j % k.w.motifs.length) + k.w.motifs.length) % k.w.motifs.length];
  function draw(k, j, cx, cy, size, o = {}) {
    const m = motif(k, j); if (!m) return;
    let { ctx } = k, s = size / 256;
    if (A && A.rec && A.depth === 0 && !/^rgba/.test(o.color || "") && !o.line) { const z = ctx.getTransform(), X = z.a * cx + z.c * cy + z.e, Y = z.b * cx + z.d * cy + z.f, r = size * 0.33; A.rec.push({ kind: "thing", x: X - r, y: Y - r, w: r * 2, h: r * 2 }); }
    if (live() && size < k.W * 0.9 && !/^rgba/.test(o.color || "")) { const v = prog(Math.max(0, A.q - 0.5), 0.45); if (v <= 0) return; s *= ease.back(v); size *= 1; o = { ...o, rot: (o.rot || 0) + Math.sin(A.t * 1.7 + cx) * 0.022 }; }
    const one = (color, dx, dy, line) => { ctx.save(); ctx.translate(cx + dx, cy + dy); ctx.rotate(o.rot || 0); ctx.scale(s * (o.flip ? -1 : 1), s); ctx.translate(-128, -128); ctx.globalAlpha *= o.a ?? 1; if (o.mode) ctx.globalCompositeOperation = o.mode; ctx.fillStyle = color; ctx.fill(path(line ? m.b : m.f), "evenodd"); ctx.restore(); };
    if (o.second) one(o.second, o.shift ?? size * 0.02, o.shift ?? size * 0.016);
    one(o.color || k.main, 0, 0, o.line);
    if (o.dots) { // halftone shading on the lower side
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(o.rot || 0); ctx.scale(s, s); ctx.translate(-128, -128); ctx.clip(path(m.f), "evenodd"); ctx.fillStyle = o.dots;
      for (let y = 0; y < 256; y += 7) for (let x = (y / 7) % 2 ? 3.5 : 0; x < 256; x += 7) { const q = clamp((x + y - 190) / 260, 0, 1); if (q > 0) { ctx.beginPath(); ctx.arc(x, y, q * 3.6, 0, 7); ctx.fill(); } } ctx.restore();
    }
  }
  function burst(k, cx, cy, r1, n, color, a0 = 0, r0 = 0) { const { ctx } = k; a0 += clock() * 0.1; ctx.fillStyle = color; for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2, b = a + Math.PI / n; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(b) * r1, cy + Math.sin(b) * r1); ctx.lineTo(cx + Math.cos(b) * r0, cy + Math.sin(b) * r0); ctx.closePath(); ctx.fill(); } }
  function pattern(k, name, color, x = 0, y = 0, w = k.W, h = k.H, t = 0) {
    const { ctx, u } = k; if (A) { t = t || clock() * 0.6; A.depth++; } ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.fillStyle = ctx.strokeStyle = color;
    const g = 150 * u;
    if (name === "scatter") { const r = rng(k.w.name); for (let b = -1; b < h / g + 1; b++) for (let a = -1; a < w / g + 1; a++) draw(k, a + b * 3 + 9, x + (a + (b % 2 ? 0.5 : 0)) * g + (t * 26 * u) % g, y + b * g + (t * 14 * u) % g, 70 * u, { color, rot: (r() - 0.5) * 0.9 }); }
    else if (name === "grid") { for (let b = 0; b < h / g; b++) for (let a = 0; a < w / g; a++) draw(k, a + b, x + (a + 0.5) * g, y + (b + 0.5) * g, 80 * u, { color }); }
    else if (name === "stripe") { for (let a = -h; a < w; a += 96 * u) { ctx.beginPath(); const z = x + a + (t * 30 * u) % (96 * u); ctx.moveTo(z, y + h); ctx.lineTo(z + h, y); ctx.lineTo(z + h + 48 * u, y); ctx.lineTo(z + 48 * u, y + h); ctx.fill(); } }
    else if (name === "check") { const q = 90 * u; for (let b = 0; b < h / q; b++) for (let a = 0; a < w / q; a++) if ((a + b) % 2) ctx.fillRect(x + a * q, y + b * q, q, q); }
    else if (name === "sun") burst(k, x + w / 2, y + h * 0.55, Math.hypot(w, h), 18, color, t * 0.12);
    else if (name === "dots") { const q = 44 * u; for (let b = 0; b < h / q; b++) for (let a = 0; a < w / q; a++) { ctx.beginPath(); ctx.arc(x + (a + (b % 2) / 2) * q, y + b * q, 8 * u, 0, 7); ctx.fill(); } }
    else if (name === "wave") { ctx.lineWidth = 9 * u; for (let b = 0; b < h + g; b += 54 * u) { ctx.beginPath(); for (let a = 0; a <= w; a += 12 * u) ctx.lineTo(x + a, y + b + Math.sin(a / (60 * u) + t) * 13 * u); ctx.stroke(); } }
    else if (name === "jali") { const q = 120 * u; ctx.lineWidth = 7 * u; for (let b = 0; b < h / q + 1; b++) for (let a = 0; a < w / q + 1; a++) { const cx = x + (a + (b % 2) / 2) * q, cy = y + b * q * 0.87; ctx.beginPath(); for (let z = 0; z < 8; z++) { const an = (z / 8) * Math.PI * 2 + Math.PI / 8, rd = q * 0.46; ctx[z ? "lineTo" : "moveTo"](cx + Math.cos(an) * rd, cy + Math.sin(an) * rd); } ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, q * 0.13, 0, 7); ctx.fill(); } }
    ctx.restore(); if (A) A.depth--;
  }
  function tornPts(k, x, y, w, h, j, sides = "tblr") {
    const r = rng(`${k.w.name}${Math.round(x + y * 7 + w)}`), st = 15 * k.u, P = [], q = (on) => (on ? (r() - 0.5) * 2 * j : 0);
    for (let a = 0; a <= w; a += st) P.push([x + a, y + q(sides.includes("t"))]); for (let a = 0; a <= h; a += st) P.push([x + w + q(sides.includes("r")), y + a]);
    for (let a = w; a >= 0; a -= st) P.push([x + a, y + h + q(sides.includes("b"))]); for (let a = h; a >= 0; a -= st) P.push([x + q(sides.includes("l")), y + a]);
    return P;
  }
  function torn(k, x, y, w, h, j, sides) { const { ctx } = k; ctx.beginPath(); tornPts(k, x, y, w, h, j, sides).forEach(([a, b], i) => ctx[i ? "lineTo" : "moveTo"](a, b)); ctx.closePath(); }
  function perf(k, x, y, w, h, r) { // postage perforation
    const { ctx } = k, st = r * 2.9, nx = Math.round(w / st), ny = Math.round(h / st), sx = w / nx, sy = h / ny;
    ctx.beginPath(); ctx.moveTo(x, y); for (let i = 0; i < nx; i++) { ctx.lineTo(x + (i + 0.5) * sx - r, y); ctx.arc(x + (i + 0.5) * sx, y, r, Math.PI, 0, true); } ctx.lineTo(x + w, y);
    for (let i = 0; i < ny; i++) { ctx.lineTo(x + w, y + (i + 0.5) * sy - r); ctx.arc(x + w, y + (i + 0.5) * sy, r, -Math.PI / 2, Math.PI / 2, true); } ctx.lineTo(x + w, y + h);
    for (let i = nx - 1; i >= 0; i--) { ctx.lineTo(x + (i + 0.5) * sx + r, y + h); ctx.arc(x + (i + 0.5) * sx, y + h, r, 0, Math.PI, true); } ctx.lineTo(x, y + h);
    for (let i = ny - 1; i >= 0; i--) { ctx.lineTo(x, y + (i + 0.5) * sy + r); ctx.arc(x, y + (i + 0.5) * sy, r, Math.PI / 2, -Math.PI / 2, true); } ctx.closePath();
  }
  function sheet(k, x, y, w, h, color, o = {}) { // a piece of paper with a soft shadow
    const { ctx, u } = k; ctx.save();
    if (live()) { const q = A.q ? A.q++ : 0, v = ease.out(prog(q, 0.4)); if (!A.q) A.q = 1; sound("paper", q); ctx.globalAlpha *= clamp(v * 2, 0, 1); ctx.translate(x + w / 2, y + h / 2); ctx.rotate((1 - v) * -0.05); ctx.scale(1.12 - 0.12 * v, 1.12 - 0.12 * v); ctx.translate(-(x + w / 2), -(y + h / 2)); }
    if (o.rot) { ctx.translate(x + w / 2, y + h / 2); ctx.rotate(o.rot); ctx.translate(-(x + w / 2), -(y + h / 2)); }
    ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 34 * u; ctx.shadowOffsetY = 14 * u; ctx.fillStyle = color;
    if (o.perf) perf(k, x, y, w, h, o.perf); else if (o.torn) torn(k, x, y, w, h, o.torn, o.sides); else rr(ctx, x, y, w, h, o.r || 0);
    ctx.fill(); ctx.shadowColor = "transparent"; ctx.clip(); surface(k, o.surface || "paper", color, x - 20 * u, y - 20 * u, w + 40 * u, h + 40 * u);
    o.inside && o.inside(); ctx.restore();
  }
  function tape(k, cx, cy, w, rot, color) { const { ctx, u } = k; ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.globalAlpha = 0.82; ctx.fillStyle = color || mix(k.second, "#FFFFFF", 0.35); const h = 46 * u; ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2, -h / 2); for (let i = 0; i <= 5; i++) ctx.lineTo(w / 2 + (i % 2 ? -7 * u : 0), -h / 2 + (h / 5) * i); ctx.lineTo(-w / 2, h / 2); for (let i = 5; i >= 0; i--) ctx.lineTo(-w / 2 + (i % 2 ? 7 * u : 0), -h / 2 + (h / 5) * i); ctx.fill(); ctx.restore(); }
  function rubber(k, text, cx, cy, size, rot, color) { // a rubber stamp
    const { ctx, u } = k; ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.globalAlpha = 0.86;
    if (live()) { const q = A.q++ + 1, v = prog(q, 0.16); sound("stamp", q); if (v <= 0) { ctx.restore(); return; } ctx.globalAlpha *= v; ctx.scale(2.1 - 1.1 * v, 2.1 - 1.1 * v); }
    ctx.font = `${k.T.hw} ${size}px ${k.T.head}${NOTO}`;
    const t = text.toUpperCase(), w = Math.min(ctx.measureText(t).width + size, k.W * 0.6), h = size * 1.75; ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = 7 * u; rr(ctx, -w / 2, -h / 2, w, h, 10 * u); ctx.stroke(); ctx.lineWidth = 2.5 * u; rr(ctx, -w / 2 + 11 * u, -h / 2 + 11 * u, w - 22 * u, h - 22 * u, 5 * u); ctx.stroke(); ctx.textAlign = "center"; ctx.fillText(t, 0, size * 0.36, w - size * 0.8); ctx.restore();
  }
  function ring(k, cx, cy, r, color) { const { ctx, u } = k; ctx.save(); ctx.strokeStyle = color; for (let i = 0; i < 4; i++) { ctx.globalAlpha = 0.12 + i * 0.05; ctx.lineWidth = (13 - i * 3) * u; ctx.beginPath(); ctx.arc(cx + i * u, cy, r - i * 2 * u, 0.3 + i * 0.4, 5.7 + i * 0.2); ctx.stroke(); } ctx.restore(); }
  function barcode(k, x, y, w, h, color) { const { ctx } = k, r = rng(k.brand); ctx.fillStyle = color; let a = x; while (a < x + w) { const z = (1 + Math.floor(r() * 4)) * 2.2 * k.u; ctx.fillRect(a, y, Math.min(z, x + w - a), h); a += z + (1 + Math.floor(r() * 3)) * 2.2 * k.u; } }
  function arcText(k, text, cx, cy, r, size, color, top = true) {
    const { ctx } = k; ctx.save(); ctx.font = `${k.T.hw} ${size}px ${k.T.head}${NOTO}`; ctx.fillStyle = color; ctx.textAlign = "center"; const t = text.toUpperCase();
    let tot = 0; const ws = [...t].map((ch) => { const w = ctx.measureText(ch).width * 1.1; tot += w; return w; }); const cap = Math.PI * 1.1 * r; if (tot > cap) { ctx.restore(); return arcText(k, text, cx, cy, r, size * (cap / tot) * 0.98, color, top); }
    let a = -tot / r / 2; [...t].forEach((ch, i) => { const z = a + ws[i] / r / 2; ctx.save(); ctx.translate(cx, cy); ctx.rotate(top ? z : -z); ctx.translate(0, top ? -r : r); ctx.fillText(ch, 0, top ? 0 : size * 0.7); ctx.restore(); a += ws[i] / r; }); ctx.restore();
  }

  // ------------------------------------------------------------------ pictures, treated the world's way
  const TONED = new Map();
  function toned(img, mode, a, b, w, h, f) {
    const key = [img.src, mode, a, b, Math.round(w), Math.round(h), f.x, f.y, f.zoom].join("|");
    if (TONED.has(key)) return TONED.get(key);
    if (TONED.size > 60) TONED.clear();
    const cv = document.createElement("canvas"), q = mode === "halftone" ? 1 : Math.min(1, 900 / w); cv.width = Math.max(2, w * q); cv.height = Math.max(2, h * q);
    const g = cv.getContext("2d", { willReadFrequently: true }); cover(g, img, 0, 0, cv.width, cv.height, f);
    try {
      const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data, A = rgb(a), B = rgb(b);
      const hist = new Uint32Array(256); let N = 0; for (let i = 0; i < p.length; i += 64) { hist[(0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]) | 0]++; N++; }
      let lo = 0, hi = 255, q = 0; while (q < N * 0.03) q += hist[lo++]; q = 0; while (q < N * 0.03) q += hist[hi--]; let mid = 0; q = 0; while (q < N * 0.5) q += hist[mid++]; const md = clamp((mid - lo) / Math.max(20, hi - lo), 0.08, 0.92), gm = Math.log(0.5) / Math.log(md);
      const lvl = (i) => Math.pow(clamp((0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2] - lo) / Math.max(20, hi - lo), 0, 1), clamp(gm, 0.5, 1.6));
      if (mode === "duotone") { for (let i = 0; i < p.length; i += 4) { const l = lvl(i); for (let z = 0; z < 3; z++) p[i + z] = A[z] + (B[z] - A[z]) * l; } g.putImageData(d, 0, 0); }
      else if (mode === "halftone") { const st = Math.max(5, w / 150); g.fillStyle = b; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = a; for (let y = 0, row = 0; y < cv.height + st; y += st * 0.86, row++) for (let x = row % 2 ? st / 2 : 0; x < cv.width + st; x += st) { const i = (Math.min(cv.height - 1, Math.floor(y)) * cv.width + Math.min(cv.width - 1, Math.floor(x))) * 4; const l = lvl(i); const rd = Math.sqrt(1 - l) * st * 0.6; if (rd > 0.4) { g.beginPath(); g.arc(x, y, rd, 0, 7); g.fill(); } } }
      else if (mode === "warm") { for (let i = 0; i < p.length; i += 4) { const l = (p[i] + p[i + 1] + p[i + 2]) / 765; for (let z = 0; z < 3; z++) p[i + z] = clamp(p[i + z] * 0.9 + (A[z] * (1 - l) * 0.16 + B[z] * l * 0.1), 0, 255); } g.putImageData(d, 0, 0); }
    } catch (e) { /* a picture from elsewhere can't be read: shown as it is */ }
    TONED.set(key, cv);
    return cv;
  }
  function photo(k, b, o = {}) {
    const { ctx, u, img } = k; if (!img) return false;
    const f = k.s.focus || {}; k.hit = b;
    if (k.cut) { // the real product: a clean cut-out, with a paper-sticker edge where the world is paper
      ctx.save(); if (o.tilt) { ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(o.tilt); ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2)); }
      if (o.sticker) { const s = silhouette(img), q = Math.min(b.w / img.width, b.h / img.height) * (f.zoom || 1), w = img.width * q, h = img.height * q, x = b.x + (b.w - w) / 2, y = b.y + (b.h - h) / 2, e = 13 * u; ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 24 * u; ctx.shadowOffsetY = 12 * u; ctx.drawImage(s, x, y, w, h); ctx.restore(); for (let a = 0; a < 18; a++) ctx.drawImage(s, x + Math.cos(a / 18 * 6.283) * e, y + Math.sin(a / 18 * 6.283) * e, w, h); ctx.drawImage(img, x, y, w, h); }
      else contain(ctx, img, b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, true, f.zoom);
      ctx.restore(); return true;
    }
    const mode = o.treat || k.w.treat, mask = o.mask || k.w.mask || "rect";
    ctx.save(); if (o.tilt) { ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(o.tilt); ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2)); }
    if (o.frame) { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 34 * u; ctx.shadowOffsetY = 14 * u; ctx.fillStyle = o.frame; ctx.fillRect(b.x - o.pad, b.y - o.pad, b.w + o.pad * 2, b.h + o.pad * 2 + (o.foot || 0)); ctx.restore(); }
    if (o.back) { ctx.fillStyle = o.back; ctx.beginPath(); shape(k, mask, b.x + 16 * u, b.y + 16 * u, b.w, b.h); ctx.fill(); }
    shape(k, mask, b.x, b.y, b.w, b.h); ctx.clip();
    const dk = o.dark || (contrast(k.ink, k.paper) > contrast(k.main, k.paper) && mode !== "halftone" ? k.ink : k.ink), lt = o.light || k.paper;
    if (mode === "full") cover(ctx, img, b.x, b.y, b.w, b.h, f); else ctx.drawImage(toned(img, mode, lum(dk) < lum(lt) ? dk : lt, lum(dk) < lum(lt) ? lt : dk, b.w, b.h, f), b.x, b.y, b.w, b.h);
    ctx.restore(); return true;
  }
  function shape(k, mask, x, y, w, h) { const { ctx, u } = k; if (mask === "arch") arch(ctx, x, y, w, h); else if (mask === "circle") { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7); } else if (mask === "torn") torn(k, x, y, w, h, 9 * u); else if (mask === "stamp") perf(k, x, y, w, h, 9 * u); else if (mask === "soft") rr(ctx, x, y, w, h, 44 * u); else if (mask === "blob") { ctx.beginPath(); for (let a = 0; a <= 72; a++) { const t = a / 72 * 6.2832, q = 1 + 0.07 * Math.sin(3 * t + 1) + 0.05 * Math.sin(5 * t); ctx[a ? "lineTo" : "moveTo"](x + w / 2 + Math.cos(t) * w / 2 * q * 0.9, y + h / 2 + Math.sin(t) * h / 2 * q * 0.9); } } else { ctx.beginPath(); ctx.rect(x, y, w, h); } }
  function silhouette(img) { if (img._sil) return img._sil; const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height; const g = cv.getContext("2d"); g.drawImage(img, 0, 0); g.globalCompositeOperation = "source-in"; g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, cv.width, cv.height); return (img._sil = cv); }

  // ------------------------------------------------------------------ the words that make a format feel real ("left|right" rows)
  function rows(k, n) {
    let d = (own(k) || []).map((x) => String(x).trim()).filter(Boolean);
    if (!d.length) d = String(k.s.body || "").split(/(?<=[.!?])\s+|\s*[·;]\s*/).filter((x) => x.length > 2);
    return d.slice(0, n).map((x) => { const [a, ...b] = x.split("|"); return [a.trim(), b.join("|").trim()]; });
  }
  const own = (k) => (k.s.props || {})[k.form] || k.s.details;
  const has = (k) => (own(k) || []).length > 0;
  const bare = (t) => String(t || "").replace(/\*/g, "");

  // ================================================================== FORMATS
  const F = {};

  // ---------- poster: one huge drawn object and one line
  F.poster = { name: "Poster", draw(k) {
    const { ctx, W, H, u, m } = k, v = k.v % 4, flip = v === 1 || v === 3, base = v < 2 ? k.paper : k.main;
    bg(k, base); if (v === 2) pattern(k, "sun", alpha(mix(k.main, k.paper, 0.35), 0.5));
    const col = v < 2 ? k.main : k.second, sec = v < 2 ? k.accent : k.ink, size = Math.min(W, H) * (H < W * 1.1 ? 0.56 : 0.78);
    const cy = flip ? H * 0.2 : H * 0.81, cx = v % 2 ? W * 0.3 : W * 0.72;
    draw(k, v, cx, cy, size, { color: contrast(col, base) > 1.4 ? col : k.ink, second: contrast(sec, base) > 1.3 ? sec : null, rot: (v % 2 ? 1 : -1) * 0.13, dots: alpha(k.ink, 0.28), shift: 16 * u });
    const t = flip ? { x: m, y: H * 0.46, w: W - 2 * m, h: H * 0.32, valign: "bottom" } : { x: m, y: 150 * u, w: W - 2 * m, h: H * 0.31 };
    if (!flip) Lb(k, k.s.kicker, m, 92 * u, W * 0.6, { bg: base });
    const r = plate(k, bare(k.s.title) && k.s.title, t, base, flip);
    const y = flip ? H * 0.8 : r.bottom + 24 * u;
    Tx(k, k.s.body, { x: m, y, w: W * (flip ? 0.86 : 0.6), h: flip ? H * 0.09 : 150 * u }, { bg: base, weight: 700 });
    foot(k, base);
  } };
  function plate(k, title, box, base) { return D(k, title, box, { bg: base, size: 158 * k.u }); }
  function foot(k, base, o = {}) { const { W, H, u, m } = k, f = fg(base, k); brand(k, m, H - 118 * u, 54 * u, f); if (k.s.cta) cta(k, k.s.cta, W - m, H - 128 * u, o.ctaBg || (contrast(k.accent, base) > 1.6 ? k.accent : k.ink), "right"); }

  // ---------- photo hero: the picture in the world's own treatment
  F.photo = { name: "Photo", needs: "photo", draw(k) {
    const { ctx, W, H, u, m } = k, v = k.v % 3;
    if (!k.img) return F.poster.draw(k);
    if (v === 0) {
      bg(k, k.paper); const b = { x: m, y: 130 * u, w: W - 2 * m, h: H * 0.5 };
      pattern(k, k.w.pattern, alpha(k.main, 0.14)); photo(k, b, { back: k.cut ? null : k.accent });
      const t = D(k, k.s.title, { x: m, y: b.y + b.h + 44 * u, w: W - 2 * m, h: H * 0.185 }, { size: 104 * u });
      Tx(k, k.s.body, { x: m, y: t.bottom + 14 * u, w: W - 2 * m, h: H * 0.86 - t.bottom }, {}); Lb(k, k.s.kicker, m, 66 * u, W * 0.7); foot(k, k.paper);
    } else if (v === 1) {
      bg(k, k.main); const w = W * 0.56; photo(k, { x: W - w, y: 0, w, h: H * 0.8 }, { mask: "rect" });
      ctx.save(); const pw = W * 0.72, ph = H * 0.4, px = 0, py = H * 0.44; sheet(k, -20 * u, py, pw, ph, k.paper, { torn: 8 * u, sides: "tbr" }); ctx.restore();
      Lb(k, k.s.kicker, m, py + 46 * u, pw - 2 * m); const t = D(k, k.s.title, { x: m, y: py + 92 * u, w: pw - m - 70 * u, h: ph * 0.5 }, { size: 96 * u });
      Tx(k, k.s.body, { x: m, y: t.bottom + 14 * u, w: pw - m - 80 * u, h: py + ph - t.bottom - 40 * u }, { size: 32 * u });
      draw(k, 1, W * 0.17, H * 0.2, W * 0.28, { color: mix(k.main, k.paper, 0.25), rot: -0.2 }); foot(k, k.main);
    } else {
      bg(k, k.second); photo(k, { x: W * 0.15, y: H * 0.15, w: W * 0.7, h: H * 0.46 }, { mask: k.cut ? null : k.w.mask === "rect" ? "circle" : k.w.mask, back: k.cut ? null : k.main, sticker: true });
      const t = D(k, k.s.title, { x: m, y: H * 0.64, w: W - 2 * m, h: H * 0.16 }, { bg: k.second, align: "center", size: 100 * u });
      Tx(k, k.s.body, { x: m, y: t.bottom + 10 * u, w: W - 2 * m, h: H * 0.885 - t.bottom - 10 * u }, { bg: k.second, align: "center", size: 32 * u }); draw(k, 2, W * 0.13, H * 0.14, 150 * u, { color: k.main, rot: -0.3 }); draw(k, 1, W * 0.87, H * 0.58, 170 * u, { color: k.accent, rot: 0.2 });
      Lb(k, k.s.kicker, 0, 70 * u, W, { align: "center", bg: k.second }); foot(k, k.second);
    }
  } };

  // ---------- packshot: the product as a hero on a set
  F.packshot = { name: "Product set", needs: "photo", draw(k) {
    const { ctx, W, H, u, m } = k; if (!k.img) return F.matchbox.draw(k);
    bg(k, k.main); pattern(k, "sun", alpha(mix(k.main, k.paper, 0.4), 0.45), 0, 0, W, H * 0.78);
    ctx.fillStyle = mix(k.paper, k.ink, 0.16); ctx.fillRect(0, H * 0.8, W, H); ctx.beginPath(); ctx.ellipse(W / 2, H * 0.8, W * 0.62, H * 0.075, 0, 0, 7); ctx.fill(); ctx.fillStyle = k.paper; ctx.beginPath(); ctx.ellipse(W / 2, H * 0.79, W * 0.62, H * 0.075, 0, 0, 7); ctx.fill();
    draw(k, 0, W * 0.15, H * 0.5, W * 0.26, { color: alpha(fg(k.main, k), 0.16), rot: -0.2 }); draw(k, 1, W * 0.86, H * 0.44, W * 0.24, { color: alpha(fg(k.main, k), 0.16), rot: 0.25 });
    photo(k, { x: W * 0.22, y: H * 0.335, w: W * 0.56, h: k.cut ? H * 0.51 : H * 0.45 }, { mask: "soft", frame: k.cut ? null : k.paper, pad: 14 * u });
    Lb(k, k.s.kicker, 0, 64 * u, W, { align: "center", bg: k.main });
    D(k, k.s.title, { x: m, y: 112 * u, w: W - 2 * m, h: H * 0.21 }, { bg: k.main, align: "center", valign: "middle", size: 118 * u });
    const f = mix(k.paper, k.ink, 0.16); Tx(k, k.s.body, { x: m, y: H * 0.885, w: W * (k.s.cta ? 0.56 : 0.84), h: H * 0.085 }, { bg: f, size: 32 * u, weight: 700, valign: "middle" }); if (k.s.cta) cta(k, k.s.cta, W - m, H * 0.893, k.accent, "right");
    brandBug(k, k.main);
  } };
  function brandBug(k, base) { const { W, u, m } = k; if (!k.s.kicker) brand(k, W / 2, 56 * u, 46 * u, fg(base, k), "center"); else 0; }

  // ---------- price board: rows on an enamel board
  F.board = { name: "Price board", needs: "details", draw(k) {
    const { ctx, W, H, u, m } = k, d = rows(k, 4); bg(k, k.second); pattern(k, k.w.pattern === "none" ? "check" : k.w.pattern, alpha(fg(k.second, k), 0.09));
    const x = 54 * u, y = 54 * u, w = W - 108 * u, h = H - 108 * u, b = contrast(k.main, k.paper) > 2.2 ? k.main : k.ink, f = fg(b, k);
    sheet(k, x, y, w, h, b, { surface: "enamel", r: 18 * u });
    ctx.strokeStyle = f; ctx.lineWidth = 6 * u; rr(ctx, x + 26 * u, y + 26 * u, w - 52 * u, h - 52 * u, 10 * u); ctx.stroke(); ctx.lineWidth = 2 * u; rr(ctx, x + 38 * u, y + 38 * u, w - 76 * u, h - 76 * u, 6 * u); ctx.stroke();
    [[x + 16, y + 16], [x + w - 16, y + 16], [x + 16, y + h - 16], [x + w - 16, y + h - 16]].forEach(([a, c]) => { ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.beginPath(); ctx.arc(a + (a < W / 2 ? 2 : -2) * u, c, 8 * u, 0, 7); ctx.fill(); ctx.strokeStyle = "rgba(0,0,0,.5)"; ctx.lineWidth = 2 * u; ctx.beginPath(); ctx.moveTo(a - 5 * u, c - 4 * u); ctx.lineTo(a + 5 * u, c + 4 * u); ctx.stroke(); });
    const ix = x + 80 * u, iw = w - 160 * u; brand(k, W / 2, y + 66 * u, 50 * u, f, "center");
    const t = D(k, k.s.title, { x: ix, y: y + 138 * u, w: iw, h: H * 0.27 }, { bg: b, align: "center", valign: "middle", size: 108 * u });
    let ry = Math.max(t.bottom + 40 * u, y + h * 0.43); draw(k, 0, W / 2, ry + 4 * u, 74 * u, { color: em(b, k) }); ctx.fillStyle = f; ctx.fillRect(ix, ry, iw / 2 - 64 * u, 4 * u); ctx.fillRect(W / 2 + 64 * u, ry, iw / 2 - 64 * u, 4 * u); ry += 64 * u;
    const end = y + h - 150 * u, rh = Math.min(96 * u, (end - ry) / Math.max(1, d.length));
    d.forEach(([a, p], i) => { const yy = ry + i * rh, pw = p ? iw * 0.3 : 0; const L = fit(ctx, a, { x: ix, y: yy, w: iw - pw - 20 * u, h: rh * 0.9, family: k.T.body, weight: 700, size: 42 * u, min: 22 * u, lh: 1.14, color: f, valign: "middle" }); if (p) { fit(ctx, p, { x: ix + iw - pw, y: yy, w: pw, h: rh * 0.9, family: k.T.head, weight: k.T.hw, caps: k.T.caps, size: 46 * u, min: 20 * u, lh: 1.05, color: em(b, k), align: "right", valign: "middle" }); } ctx.fillStyle = alpha(f, 0.3); for (let q = ix; q < ix + iw; q += 15 * u) ctx.fillRect(q, yy + rh * 0.96, 5 * u, 2.5 * u); });
    const left = ry + d.length * rh; if (!has(k)) { /* body is already in the rows */ } else Tx(k, k.s.body, { x: ix, y: Math.max(left + 12 * u, end - 50 * u), w: iw, h: y + h - 62 * u - Math.max(left + 12 * u, end - 50 * u) }, { bg: b, align: "center", valign: "middle", size: 31 * u });
  } };

  // ---------- ticket
  F.ticket = { name: "Ticket", needs: "details", draw(k) {
    const { ctx, W, H, u, m } = k, d = rows(k, 4), base = k.v % 2 ? k.main : k.accent; bg(k, base); pattern(k, k.w.pattern, alpha(fg(base, k), 0.1));
    const x = 70 * u, w = W - 140 * u, y = H * 0.085, h = H * 0.8, cutY = y + h * 0.72;
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.028); ctx.translate(-W / 2, -H / 2); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 40 * u; ctx.shadowOffsetY = 16 * u; ctx.fillStyle = k.paper; const q = 34 * u;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, cutY - q); ctx.arc(x + w, cutY, q, -Math.PI / 2, Math.PI / 2, true); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, cutY + q); ctx.arc(x, cutY, q, Math.PI / 2, -Math.PI / 2, true); ctx.closePath(); ctx.fill(); ctx.shadowColor = "transparent"; ctx.save(); ctx.clip(); surface(k, "paper", k.paper, x, y, w, h);
    const hb = contrast(k.main, k.paper) > 2.4 && base !== k.main ? k.main : k.ink; ctx.fillStyle = hb; ctx.fillRect(x, y, w, 128 * u); ctx.restore();
    brand(k, x + 46 * u, y + 38 * u, 52 * u, fg(hb, k)); Lb(k, k.s.kicker, x + w * 0.5, y + 48 * u, w * 0.5 - 46 * u, { align: "right", bg: hb });
    const t = D(k, k.s.title, { x: x + 46 * u, y: y + 172 * u, w: w - 92 * u, h: h * 0.31 }, { size: 112 * u });
    const gx = x + 46 * u, gw = w - 92 * u, gy = Math.max(t.bottom + 32 * u, y + h * 0.46), cols = 2, ch = (cutY - gy - 26 * u) / Math.ceil(Math.max(1, d.length) / cols);
    d.forEach(([a, b], i) => { const cx = gx + (i % 2) * (gw / 2), cy = gy + Math.floor(i / 2) * ch, two = !!b; if (two) Lb(k, a, cx, cy, gw / 2 - 20 * u, { size: 21, color: alpha(k.ink, 0.62) }); fit(ctx, two ? b : a, { x: cx, y: cy + (two ? 32 * u : 0), w: gw / 2 - 24 * u, h: ch - (two ? 44 * u : 12 * u), family: k.T.body, weight: 700, size: 37 * u, min: 20 * u, lh: 1.14, color: fg(k.paper, k) }); });
    ctx.strokeStyle = alpha(k.ink, 0.5); ctx.lineWidth = 4 * u; ctx.setLineDash([13 * u, 13 * u]); ctx.beginPath(); ctx.moveTo(x + q + 14 * u, cutY); ctx.lineTo(x + w - q - 14 * u, cutY); ctx.stroke(); ctx.setLineDash([]);
    draw(k, 0, x + w - 120 * u, cutY + (y + h - cutY) / 2, 150 * u, { color: hb, rot: 0.1 }); Tx(k, has(k) ? k.s.body : "", { x: gx, y: cutY + 34 * u, w: w * 0.62, h: (y + h - cutY) * 0.42 }, { size: 31 * u }); barcode(k, gx, y + h - 92 * u, w * 0.5, 56 * u, k.ink);
    ctx.restore(); if (k.s.cta) cta(k, k.s.cta, W / 2, H - 112 * u, fg(base, k), "center");
  } };

  // ---------- receipt
  F.receipt = { name: "Bill", needs: "details", draw(k) {
    const { ctx, W, H, u } = k, d = rows(k, 5), base = k.v % 2 ? k.main : k.second; bg(k, base); draw(k, 1, W * 0.92, H * 0.18, W * 0.5, { color: alpha(fg(base, k), 0.12), rot: 0.2 }); draw(k, 0, W * 0.06, H * 0.8, W * 0.46, { color: alpha(fg(base, k), 0.12), rot: -0.3 });
    const w = W * 0.68, x = (W - w) / 2, y = 50 * u, h = H - 100 * u, P = "#FBF8F1", I = "#1B1917", fam = "'VT323'";
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(0.026); ctx.translate(-W / 2, -H / 2); if (live()) { const v = clamp(A.t / 0.9, 0, 1); ctx.translate(0, (1 - v) * H * 0.9); } ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 44 * u; ctx.shadowOffsetY = 18 * u; ctx.fillStyle = P;
    const z = 22 * u; ctx.beginPath(); ctx.moveTo(x, y + z); for (let a = 0; a <= w; a += z) ctx.lineTo(x + a, y + (Math.round(a / z) % 2 ? z : 0)); ctx.lineTo(x + w, y + h); for (let a = w; a >= 0; a -= z) ctx.lineTo(x + a, y + h - (Math.round(a / z) % 2 ? z : 0)); ctx.closePath(); ctx.fill(); ctx.shadowColor = "transparent"; const g = ctx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, "rgba(0,0,0,.08)"); g.addColorStop(0.1, "rgba(0,0,0,0)"); g.addColorStop(0.9, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.1)"); ctx.fillStyle = g; ctx.fill();
    const ix = x + 48 * u, iw = w - 96 * u, cx = x + w / 2, dash = (yy) => { ctx.fillStyle = I; for (let a = ix; a < ix + iw; a += 18 * u) ctx.fillRect(a, yy, 10 * u, 3 * u); };
    draw(k, 0, cx, y + 100 * u, 92 * u, { color: I }); fit(ctx, k.brand.toUpperCase(), { x: ix, y: y + 152 * u, w: iw, h: 74 * u, family: fam, size: 72 * u, min: 34 * u, lh: 1, color: I, align: "center", maxLines: 1 }); if (k.s.kicker) fit(ctx, k.s.kicker.toUpperCase(), { x: ix, y: y + 222 * u, w: iw, h: 40 * u, family: fam, size: 34 * u, min: 22 * u, lh: 1.1, color: I, align: "center", maxLines: 1 }); dash(y + 276 * u);
    let yy = y + 300 * u; const tot = y + h * 0.6, rh = Math.min(74 * u, (tot - yy) / Math.max(1, d.length)); d.forEach(([a, b]) => { fit(ctx, a, { x: ix, y: yy, w: b ? iw * 0.68 : iw, h: rh, family: fam, size: 44 * u, min: 26 * u, lh: 0.95, color: I, valign: "middle" }); if (b) fit(ctx, b, { x: ix + iw * 0.7, y: yy, w: iw * 0.3, h: rh, family: fam, size: 44 * u, min: 24 * u, lh: 0.95, color: I, align: "right", valign: "middle" }); yy += rh; });
    yy = Math.max(yy + 14 * u, y + h * 0.5); dash(yy); fit(ctx, "TOTAL", { x: ix, y: yy + 18 * u, w: iw, h: 44 * u, family: fam, size: 40 * u, lh: 1, color: I });
    const t = fit(ctx, k.s.title, { x: ix, y: yy + 60 * u, w: iw, h: y + h * 0.79 - yy - 60 * u, family: k.T.head, weight: k.T.hw, caps: k.T.caps, track: k.T.tight, lh: k.T.lh, size: 92 * u, min: 34 * u, color: I, em: contrast(k.main, P) > 3 ? k.main : contrast(k.accent, P) > 3 ? k.accent : I }); dash(t.bottom + 22 * u);
    fit(ctx, has(k) ? bare(k.s.body) : "", { x: ix, y: t.bottom + 38 * u, w: iw, h: Math.max(30 * u, y + h - 136 * u - t.bottom - 38 * u), family: fam, size: 36 * u, min: 22 * u, lh: 1.02, color: I, align: "center" }); barcode(k, ix + iw * 0.14, y + h - 112 * u, iw * 0.72, 54 * u, I); ctx.restore();
    if (k.s.cta) rubber(k, k.s.cta, W * 0.72, H * 0.115, 30 * u, 0.16, contrast(k.accent, P) > 2.4 ? k.accent : "#C0392B");
  } };

  // ---------- newspaper
  F.news = { name: "Front page", draw(k) {
    const { ctx, W, H, u, m } = k, P = mix(k.paper, "#EDE7DA", 0.5), I = "#1A1816"; surface(k, "news", P);
    ctx.fillStyle = I; ctx.fillRect(m, 56 * u, W - 2 * m, 4 * u); fit(ctx, k.brand, { x: m, y: 72 * u, w: W - 2 * m, h: 118 * u, family: "'Pirata One'", size: 124 * u, min: 60 * u, lh: 1, color: I, align: "center", valign: "middle", maxLines: 1 });
    ctx.fillRect(m, 200 * u, W - 2 * m, 3 * u); Lb(k, k.s.kicker || k.w.name, m, 210 * u, W * 0.55, { color: I, size: 21 }); Lb(k, "Late edition", W * 0.6, 210 * u, W * 0.4 - m, { color: I, size: 21, align: "right" }); ctx.fillRect(m, 250 * u, W - 2 * m, 5 * u);
    const pic = !!k.img, t = D(k, k.s.title, { x: m, y: 272 * u, w: W - 2 * m, h: H * (pic ? 0.23 : 0.4) }, { color: I, em: contrast(k.main, P) > 3 ? k.main : I, size: pic ? 122 * u : 168 * u, emBox: null }); let y = t.bottom + 26 * u; const b = H - 150 * u, cw = (W - 2 * m - 30 * u) / 2;
    if (pic) { const h = Math.min(H * 0.34, b - y); photo(k, { x: m, y, w: cw * 1.2, h }, { treat: "halftone", mask: "rect", dark: I, light: P }); const cx = m + cw * 1.2 + 30 * u, w2 = W - m - cx; Tx(k, k.s.body, { x: cx, y, w: w2, h: h * 0.62 }, { color: I, size: 35 * u }); fake(k, cx, y + h * 0.66, w2, h * 0.34, I); fake(k, m, y + h + 24 * u, W - 2 * m, b - y - h - 24 * u, I, 3); }
    else { draw(k, 0, m + cw / 2, y + (b - y) / 2, Math.min(cw * 0.95, b - y), { color: I, dots: alpha(P, 0.5) }); const cx = m + cw + 30 * u; Tx(k, k.s.body, { x: cx, y, w: cw, h: (b - y) * 0.5 }, { color: I, size: 38 * u }); fake(k, cx, y + (b - y) * 0.54, cw, (b - y) * 0.46, I); }
    ctx.fillStyle = I; ctx.fillRect(m, H - 130 * u, W - 2 * m, 3 * u); brand(k, m, H - 108 * u, 44 * u, I); if (k.s.cta) cta(k, k.s.cta, W - m, H - 114 * u, contrast(k.main, P) > 2.4 ? k.main : I, "right");
  } };
  function fake(k, x, y, w, h, color, cols = 1) { const { ctx, u } = k, r = rng(k.brand + x), g = 26 * u, cw = (w - g * (cols - 1)) / cols; ctx.fillStyle = alpha(color, 0.34); for (let c = 0; c < cols; c++) for (let a = y; a < y + h - 8 * u; a += 19 * u) ctx.fillRect(x + c * (cw + g), a, cw * (r() < 0.14 ? 0.5 : 0.93 + r() * 0.07), 6 * u); }

  // ---------- notebook page
  F.note = { name: "Notebook", draw(k) {
    const { ctx, W, H, u, m } = k; bg(k, k.second); pattern(k, k.w.pattern, alpha(fg(k.second, k), 0.1)); const x = 80 * u, y = 70 * u, w = W - 150 * u, h = H - 250 * u, P = "#FCFAF2", pen = contrast(k.main, P) > 3.4 ? k.main : "#1E3A8A";
    sheet(k, x, y, w, h, P, { rot: -0.018, surface: "lined", torn: 7 * u, sides: "b", inside: () => {
      ctx.fillStyle = alpha("#000", 0.16); for (let a = y + 70 * u; a < y + h; a += 150 * u) { ctx.beginPath(); ctx.arc(x + 48 * u, a, 13 * u, 0, 7); ctx.fill(); }
      if (k.s.kicker) Hd(k, k.s.kicker, { x: x + 150 * u, y: y + 60 * u, w: w - 210 * u, h: 76 * u }, { color: alpha("#222", 0.75), size: 46 * u, maxLines: 1 });
      const t = Hd(k, k.s.title, { x: x + 150 * u, y: y + 150 * u, w: w - 210 * u, h: h * (k.tall ? 0.6 : 0.44) }, { color: pen, em: contrast(k.accent, P) > 2.6 ? k.accent : "#C0392B", size: (k.tall ? 190 : 136) * u, min: 52 * u, lh: 1.06, weight: 700 });
      ctx.strokeStyle = contrast(k.accent, P) > 1.6 ? k.accent : "#E0A458"; ctx.lineWidth = 9 * u; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(x + 152 * u, t.bottom + 22 * u); ctx.bezierCurveTo(x + w * 0.4, t.bottom + 4 * u, x + w * 0.6, t.bottom + 44 * u, x + w * 0.8, t.bottom + 16 * u); ctx.stroke();
      const d = has(k) ? rows(k, 4) : []; let yy = t.bottom + 70 * u, end = yy; if (d.length) d.forEach(([a, b]) => { const rr2 = Hd(k, `${b ? a + ": " + b : a}`, { x: x + 212 * u, y: yy, w: w - 270 * u, h: 110 * u }, { color: "#262320", size: 48 * u }); ctx.strokeStyle = pen; ctx.lineWidth = 5 * u; ctx.strokeRect(x + 154 * u, yy + 10 * u, 34 * u, 34 * u); yy = rr2.bottom + 22 * u; end = yy; }); else end = Hd(k, bare(k.s.body), { x: x + 150 * u, y: yy, w: w - 230 * u, h: y + h - yy - 100 * u }, { color: "#262320", size: 54 * u }).bottom;
      const ds = Math.min(170 * u, (y + h - 40 * u - end) * 0.8); if (ds > 80 * u) draw(k, 0, x + w - 120 * u, y + h - 44 * u - ds * 0.6, ds, { color: alpha(pen, 0.85), line: true, rot: 0.15 });
    } });
     tape(k, W * 0.5, y + 8 * u, 220 * u, 0.04); foot(k, k.second);
  } };

  // ---------- matchbox label
  F.matchbox = { name: "Label", draw(k) {
    const { ctx, W, H, u } = k; bg(k, k.ink); const x = 70 * u, y = 70 * u, w = W - 140 * u, h = H - 140 * u, cx = W / 2; sheet(k, x, y, w, h, k.main, { surface: "riso", r: 6 * u, inside: () => { pattern(k, "sun", mix(k.main, k.paper, 0.22), x, y, w, h); } });
    ctx.strokeStyle = k.paper; ctx.lineWidth = 14 * u; ctx.strokeRect(x + 30 * u, y + 30 * u, w - 60 * u, h - 60 * u); ctx.strokeStyle = k.ink; ctx.lineWidth = 4 * u; ctx.strokeRect(x + 46 * u, y + 46 * u, w - 92 * u, h - 92 * u);
    for (let a = x + 60 * u; a < x + w - 50 * u; a += 34 * u) { ctx.fillStyle = k.accent; [y + 30 * u, y + h - 30 * u].forEach((b) => { ctx.beginPath(); ctx.arc(a, b, 5 * u, 0, 7); ctx.fill(); }); }
    const hy = y + h * 0.155; ribbonBand(k, cx, hy, w * 0.82, 130 * u, k.paper, k.ink); fit(ctx, k.brand, { x: cx - w * 0.33, y: hy - 56 * u, w: w * 0.66, h: 112 * u, family: k.T.head, weight: k.T.hw, caps: k.T.caps, size: 92 * u, min: 36 * u, lh: 1, color: fg(k.paper, k), align: "center", valign: "middle", maxLines: 1 });
    const cy = y + h * 0.43, r = Math.min(w * 0.255, h * 0.2); ctx.fillStyle = k.paper; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); ctx.strokeStyle = k.ink; ctx.lineWidth = 6 * u; ctx.stroke(); ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.arc(cx, cy, r - 18 * u, 0, 7); ctx.stroke();
    if (k.img) photo(k, { x: cx - r * 0.82, y: cy - r * 0.82, w: r * 1.64, h: r * 1.64 }, { mask: "circle", sticker: false }); else draw(k, 0, cx, cy, r * 1.35, { color: contrast(k.main, k.paper) > 1.8 ? k.main : k.ink, second: alpha(k.accent, 0.95), dots: alpha(k.ink, 0.4), shift: 9 * u });
    draw(k, 1, x + w * 0.14, cy, 110 * u, { color: k.paper }); draw(k, 1, x + w * 0.86, cy, 110 * u, { color: k.paper, flip: true });
    const t = D(k, k.s.title, { x: x + 84 * u, y: cy + r + 34 * u, w: w - 168 * u, h: h * 0.2 }, { bg: k.main, align: "center", valign: "middle", size: 92 * u }); Tx(k, k.s.body, { x: x + 100 * u, y: t.bottom + 12 * u, w: w - 200 * u, h: y + h - 72 * u - t.bottom - 12 * u }, { bg: k.main, align: "center", valign: "middle", size: 31 * u, weight: 700 });
  } };
  function ribbonBand(k, cx, cy, w, h, color, edge) { const { ctx, u } = k; ctx.fillStyle = mix(color, "#000", 0.25); ctx.beginPath(); ctx.moveTo(cx - w / 2, cy - h / 2 + 24 * u); ctx.lineTo(cx - w / 2 - 34 * u, cy - h / 2 + 24 * u); ctx.lineTo(cx - w / 2 - 8 * u, cy + 12 * u); ctx.lineTo(cx - w / 2 - 34 * u, cy + h / 2 + 24 * u); ctx.lineTo(cx - w / 2 + 60 * u, cy + h / 2 + 24 * u); ctx.lineTo(cx + w / 2 - 60 * u, cy + h / 2 + 24 * u); ctx.lineTo(cx + w / 2 + 34 * u, cy + h / 2 + 24 * u); ctx.lineTo(cx + w / 2 + 8 * u, cy + 12 * u); ctx.lineTo(cx + w / 2 + 34 * u, cy - h / 2 + 24 * u); ctx.lineTo(cx + w / 2, cy - h / 2 + 24 * u); ctx.fill(); ctx.fillStyle = color; ctx.fillRect(cx - w / 2, cy - h / 2, w, h); ctx.strokeStyle = edge; ctx.lineWidth = 4 * u; ctx.strokeRect(cx - w / 2 + 9 * u, cy - h / 2 + 9 * u, w - 18 * u, h - 18 * u); }

  // ---------- postage stamp
  F.stamp = { name: "Stamp", draw(k) {
    const { ctx, W, H, u } = k; bg(k, k.second); pattern(k, k.w.pattern, alpha(fg(k.second, k), 0.08)); const w = W * 0.78, h = H * 0.72, x = (W - w) / 2, y = H * 0.07;
    sheet(k, x, y, w, h, "#FDFBF5", { perf: 15 * u, rot: 0.02, inside: () => { const px = x + 52 * u, py = y + 52 * u, pw = w - 104 * u, ph = h - 104 * u; ctx.save(); ctx.beginPath(); ctx.rect(px, py, pw, ph); ctx.clip(); surface(k, "riso", k.main, px, py, pw, ph); pattern(k, k.img ? "none" : "sun", alpha(k.paper, 0.18), px, py, pw, ph);
      if (k.img) photo(k, k.cut ? { x: px + 40 * u, y: py + 30 * u, w: pw - 80 * u, h: ph * 0.56 } : { x: px, y: py, w: pw, h: ph * 0.6 }, { mask: "rect", treat: k.w.treat === "full" ? "warm" : k.w.treat }); else draw(k, 0, px + pw / 2, py + ph * 0.33, ph * 0.5, { color: k.paper, second: k.accent, dots: alpha(k.ink, 0.35) });
      ctx.fillStyle = k.main; ctx.fillRect(px, py + ph * 0.6, pw, ph * 0.4); const t = D(k, k.s.title, { x: px + 36 * u, y: py + ph * 0.6 + 26 * u, w: pw - 72 * u, h: ph * 0.4 - 112 * u }, { bg: k.main, size: 92 * u, valign: "middle" }); Lb(k, k.s.kicker || k.w.name, px + 36 * u, py + ph - 62 * u, pw * 0.6, { bg: k.main, size: 23 }); brand(k, px + pw - 34 * u, py + ph - 78 * u, 46 * u, fg(k.main, k), "right"); ctx.restore(); } });
    ctx.save(); ctx.strokeStyle = alpha(k.ink, 0.75); ctx.lineWidth = 5 * u; const cx = x + w * 0.9, cy = y + h * 0.07; [92, 66].forEach((r) => { ctx.beginPath(); ctx.arc(cx, cy, r * u, 0, 7); ctx.stroke(); }); for (let i = 0; i < 4; i++) { ctx.beginPath(); for (let a = 0; a < 190 * u; a += 6 * u) ctx.lineTo(cx - 100 * u - a, cy - 48 * u + i * 32 * u + Math.sin(a / (20 * u)) * 9 * u); ctx.stroke(); } draw(k, 1, cx, cy, 80 * u, { color: alpha(k.ink, 0.8) }); ctx.restore();
    Tx(k, k.s.body, { x: x, y: y + h + 46 * u, w: w * (k.s.cta ? 0.64 : 1), h: H - (y + h + 46 * u) - 70 * u }, { bg: k.second, size: 36 * u, weight: 700, valign: "middle" }); if (k.s.cta) cta(k, k.s.cta, x + w, H - 150 * u, contrast(k.accent, k.second) > 1.5 ? k.accent : k.ink, "right");
  } };

  // ---------- formal letter with a rubber stamp
  F.letter = { name: "Letter", draw(k) {
    const { ctx, W, H, u } = k, base = k.v % 2 ? k.ink : k.main; bg(k, base); draw(k, 2, W * 0.88, H * 0.86, W * 0.6, { color: alpha(fg(base, k), 0.1) }); const x = 100 * u, y = 84 * u, w = W - 200 * u, h = H - 168 * u, P = "#FBF9F3", I = "#23201D";
    sheet(k, x, y, w, h, P, { rot: 0.016, inside: () => {
      ctx.fillStyle = contrast(k.main, P) > 2 ? k.main : k.ink; ctx.fillRect(x, y, w, 16 * u); brand(k, x + 70 * u, y + 66 * u, 56 * u, contrast(k.main, P) > 3 ? k.main : I); Lb(k, k.s.kicker, x + w * 0.5, y + 82 * u, w * 0.5 - 70 * u, { color: alpha(I, 0.6), size: 22, align: "right" }); ctx.fillStyle = alpha(I, 0.25); ctx.fillRect(x + 70 * u, y + 146 * u, w - 140 * u, 2 * u);
      fit(ctx, "To whom it may concern,", { x: x + 70 * u, y: y + 190 * u, w: w - 140 * u, h: 50 * u, family: "'Courier Prime'", size: 34 * u, lh: 1.2, color: I, maxLines: 1 });
      const t = even(ctx, k.s.title, { x: x + 70 * u, y: y + 260 * u, w: w - 140 * u, h: Math.min(h * (k.tall ? 0.56 : 0.4), h - 620 * u), family: "'Special Elite'", size: (k.tall ? 150 : 98) * u, min: 38 * u, lh: 1.16, color: I, em: contrast(k.main, P) > 3 ? k.main : "#B83227" });
      fit(ctx, bare(k.s.body), { x: x + 70 * u, y: t.bottom + 34 * u, w: w - 140 * u, h: Math.max(60 * u, Math.min(h * 0.22, y + h - 270 * u - t.bottom - 34 * u)), family: "'Courier Prime'", size: 38 * u, min: 22 * u, lh: 1.3, color: I }); Hd(k, "Yours,", { x: x + 70 * u, y: y + h - 244 * u, w: w * 0.4, h: 60 * u }, { color: I, size: 48 * u }); Hd(k, k.brand, { x: x + 70 * u, y: y + h - 190 * u, w: w * 0.5, h: 80 * u }, { color: contrast(k.main, P) > 3 ? k.main : "#1E3A8A", size: 70 * u, maxLines: 1, weight: 700 });
    } });
    rubber(k, bare(k.s.cta || (has(k) ? rows(k, 1)[0][0] : "Noted")).slice(0, 14), x + w * 0.72, y + h - 150 * u, 46 * u, -0.16, contrast(k.accent, P) > 2.2 ? k.accent : "#B83227");
  } };

  // ---------- exam paper: pick the right answer
  F.exam = { name: "Question paper", needs: "details", draw(k) {
    const { ctx, W, H, u } = k, d = rows(k, 4).map((x) => x[1] ? `${x[0]}: ${x[1]}` : x[0]); bg(k, k.main); pattern(k, k.w.pattern, alpha(fg(k.main, k), 0.1)); const x = 80 * u, y = 70 * u, w = W - 160 * u, h = H - 250 * u, P = "#FCFAF3", I = "#1D1B19", red = contrast(k.accent, P) > 2.4 ? k.accent : "#C0392B";
    sheet(k, x, y, w, h, P, { rot: -0.012, inside: () => {
      fit(ctx, (k.s.kicker || k.w.name).toUpperCase(), { x: x + 60 * u, y: y + 46 * u, w: w - 120 * u, h: 44 * u, family: k.T.body, weight: 700, size: 31 * u, min: 20 * u, lh: 1.1, color: I, align: "center", maxLines: 1 }); ctx.fillStyle = I; ctx.fillRect(x + 60 * u, y + 104 * u, w - 120 * u, 4 * u);
      fit(ctx, "Q1.", { x: x + 60 * u, y: y + 134 * u, w: 110 * u, h: 80 * u, family: k.T.head, weight: k.T.hw, size: 56 * u, lh: 1.1, color: I, maxLines: 1 }); const t = D(k, k.s.title, { x: x + 172 * u, y: y + 130 * u, w: w - 232 * u, h: h * 0.3 }, { color: I, em: contrast(k.main, P) > 3 ? k.main : red, size: 88 * u, emBox: null }); let yy = Math.max(t.bottom + 34 * u, y + h * 0.38); const rh = Math.min(118 * u, (y + h * 0.86 - yy) / Math.max(1, d.length));
      d.forEach((o, i) => { const right = /^\*/.test(o) || (i === d.length - 1 && !d.some((q) => /^\*/.test(q))), txt = o.replace(/^\*\s*/, ""); ctx.strokeStyle = I; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.arc(x + 100 * u, yy + rh / 2, 31 * u, 0, 7); ctx.stroke(); fit(ctx, "ABCD"[i], { x: x + 70 * u, y: yy + rh / 2 - 30 * u, w: 60 * u, h: 60 * u, family: k.T.body, weight: 700, size: 35 * u, lh: 1, color: I, align: "center", valign: "middle" }); fit(ctx, txt, { x: x + 158 * u, y: yy, w: w - 230 * u, h: rh * 0.94, family: k.T.body, weight: right ? 700 : 400, size: 41 * u, min: 23 * u, lh: 1.16, color: I, valign: "middle" });
        if (right) item(k, x + 100 * u, yy + rh / 2, () => { ctx.save(); ctx.strokeStyle = red; ctx.lineWidth = 9 * u; ctx.lineCap = "round"; ctx.beginPath(); ctx.ellipse(x + 100 * u, yy + rh / 2, 50 * u, 45 * u, -0.2, 0.3, 6.2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x + w - 108 * u, yy + rh / 2); ctx.lineTo(x + w - 84 * u, yy + rh / 2 + 26 * u); ctx.lineTo(x + w - 32 * u, yy + rh / 2 - 40 * u); ctx.stroke(); ctx.restore(); }, "slam"); yy += rh; });
      Hd(k, has(k) ? bare(k.s.body) : "", { x: x + 70 * u, y: yy + 14 * u, w: w - 140 * u, h: y + h - yy - 40 * u }, { color: red, size: 46 * u, valign: "middle" });
    } }); foot(k, k.main);
  } };

  // ---------- phone: notifications piling up, or a chat
  F.phone = { name: "Phone", draw(k) {
    const { ctx, W, H, u } = k, d = rows(k, 4); bg(k, k.main); pattern(k, k.w.pattern, alpha(fg(k.main, k), 0.1)); const w = W * 0.66, x = (W - w) / 2, y = H * 0.09, h = H * 1.02; ctx.save(); ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 60 * u; ctx.fillStyle = "#0D0C0B"; rr(ctx, x - 16 * u, y - 16 * u, w + 32 * u, h, 84 * u); ctx.fill(); ctx.restore(); ctx.save(); rr(ctx, x, y, w, h, 70 * u); ctx.clip(); const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, mix(k.second, "#000", 0.35)); g.addColorStop(1, mix(k.main, "#000", 0.55)); ctx.fillStyle = g; ctx.fillRect(x, y, w, h); draw(k, 0, x + w * 0.5, y + h * 0.62, w * 1.1, { color: "rgba(255,255,255,.06)" });
    ctx.fillStyle = "#0D0C0B"; rr(ctx, W / 2 - 88 * u, y + 24 * u, 176 * u, 44 * u, 22 * u); ctx.fill(); const pad = 34 * u; let yy = y + 118 * u;
    const card = (who, txt, big) => { const size = (big ? 54 : 33) * u, ix = x + pad + 92 * u, iw = w - pad * 2 - 118 * u; const ms = fit(ctx, txt, { x: ix, y: 0, w: iw, h: big ? 330 * u : 150 * u, family: big ? k.T.head : k.T.body, weight: big ? k.T.hw : 400, caps: big && k.T.caps, size, min: 23 * u, lh: big ? Math.max(1.06, k.T.lh) : 1.24, draw: false }); const ch = ms.height + 82 * u; if (yy + ch > H - (k.s.cta ? 170 : 60) * u) return; item(k, x + w / 2, yy + ch / 2, () => { ctx.fillStyle = big ? k.paper : "rgba(255,255,255,.9)"; rr(ctx, x + pad, yy, w - pad * 2, ch, 34 * u); ctx.fill(); ctx.fillStyle = big ? (contrast(k.main, k.paper) > 1.8 ? k.main : k.ink) : mix(k.second, "#777", 0.4); rr(ctx, x + pad + 22 * u, yy + 22 * u, 54 * u, 54 * u, 15 * u); ctx.fill(); draw(k, big ? 0 : Math.round(yy), x + pad + 49 * u, yy + 49 * u, 36 * u, { color: "#fff" }); const I = big ? fg(k.paper, k) : "#1B1917"; fit(ctx, who, { x: ix, y: yy + 20 * u, w: iw, h: 34 * u, family: k.T.body, weight: 700, size: 26 * u, min: 18 * u, lh: 1.1, color: alpha(I, 0.66), maxLines: 1 }); fit(ctx, txt, { x: ix, y: yy + 56 * u, w: iw, h: big ? 330 * u : 150 * u, family: big ? k.T.head : k.T.body, weight: big ? k.T.hw : 400, caps: big && k.T.caps, size, min: 23 * u, lh: big ? Math.max(1.06, k.T.lh) : 1.24, color: I, em: em(k.paper, k) }); }); yy += ch + 18 * u; };
    const chat = /^[^:]{1,18}:\s/.test(bare(k.s.title)); d.slice(0, has(k) ? 2 : 0).forEach(([a, b]) => card(b ? a : "Today", b || a)); if (chat) card(bare(k.s.title).split(":")[0], bare(k.s.title).split(":").slice(1).join(":").trim(), true); else card(k.s.type === "meme" ? "Your friend" : k.s.kicker || k.brand, k.s.title, true);
    d.slice(2, has(k) ? 4 : 2).forEach(([a, b]) => card(b ? a : "Today", b || a)); if (k.s.body && (has(k) || chat)) card(k.brand, bare(k.s.body).replace(new RegExp(`^${k.brand}:\\s*`, "i"), "")); ctx.restore(); brand(k, W / 2, 34 * u, 50 * u, fg(k.main, k), "center"); if (k.s.cta) cta(k, k.s.cta, W / 2, H - 116 * u, k.accent, "center");
  } };

  // ---------- computer window
  F.window = { name: "Window", draw(k) {
    const { ctx, W, H, u } = k; bg(k, k.second); pattern(k, "dots", alpha(fg(k.second, k), 0.16)); draw(k, 2, W * 0.84, H * 0.16, 250 * u, { color: k.main, rot: 0.2 }); const win = (x, y, w, h, t, bar, body, inside) => { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 0; ctx.shadowOffsetX = ctx.shadowOffsetY = 14 * u; ctx.fillStyle = body; ctx.fillRect(x, y, w, h); ctx.restore(); ctx.strokeStyle = k.ink; ctx.lineWidth = 6 * u; ctx.strokeRect(x, y, w, h); ctx.fillStyle = bar; ctx.fillRect(x, y, w, 70 * u); ctx.strokeRect(x, y, w, 70 * u); fit(ctx, t, { x: x + 24 * u, y: y + 14 * u, w: w - 170 * u, h: 44 * u, family: k.T.body, weight: 700, size: 29 * u, min: 18 * u, lh: 1.3, color: fg(bar, k), maxLines: 1 }); ["—", "□", "×"].forEach((z, i) => { ctx.font = `700 ${34 * u}px 'DM Sans'`; ctx.fillStyle = fg(bar, k); ctx.fillText(z, x + w - (150 - i * 46) * u, y + 47 * u); }); inside && inside(); };
    win(60 * u, H * 0.13, W * 0.6, H * 0.26, k.w.name, k.accent, k.paper); fake(k, 100 * u, H * 0.13 + 110 * u, W * 0.5, H * 0.14, k.ink); const x = 110 * u, y = H * 0.24, w = W - 170 * u, h = H * 0.6; win(x, y, w, h, k.s.kicker || k.brand, contrast(k.main, k.paper) > 1.6 ? k.main : k.ink, k.paper, () => { draw(k, 0, x + 140 * u, y + 210 * u, 170 * u, { color: contrast(k.main, k.paper) > 1.8 ? k.main : k.ink, second: k.accent }); const t = D(k, k.s.title, { x: x + 260 * u, y: y + 120 * u, w: w - 310 * u, h: h * 0.44 }, { size: 94 * u }); const b = Tx(k, k.s.body, { x: x + 60 * u, y: Math.max(t.bottom + 30 * u, y + 320 * u), w: w - 120 * u, h: Math.max(60 * u, y + h - 150 * u - Math.max(t.bottom + 30 * u, y + 320 * u)) }, { size: 36 * u }); const btn = (tx, bx, bgc) => { ctx.font = `700 ${30 * u}px ${k.T.body}`; const bw = Math.min(ctx.measureText(tx).width + 70 * u, w * 0.46); ctx.fillStyle = bgc; ctx.fillRect(bx - bw, y + h - 112 * u, bw, 72 * u); ctx.strokeStyle = k.ink; ctx.lineWidth = 5 * u; ctx.strokeRect(bx - bw, y + h - 112 * u, bw, 72 * u); ctx.fillStyle = fg(bgc, k); ctx.textAlign = "center"; ctx.fillText(tx, bx - bw / 2, y + h - 66 * u, bw - 30 * u); ctx.textAlign = "left"; return bw; }; const a = btn(k.s.cta || "OK", x + w - 46 * u, k.accent); const alt = (rows(k, 1)[0] || [""])[0]; if (has(k) && alt.length < 22) btn(alt, x + w - 72 * u - a, k.paper); }); brand(k, k.m, H - 110 * u, 54 * u, fg(k.second, k));
  } };

  // ---------- tear-off calendar
  F.calendar = { name: "Calendar", draw(k) {
    const { ctx, W, H, u } = k, st = bare(k.s.title).match(/[₹$]?\d[\d,.:]*\s?(?:%|★|am|pm|AM|PM|x)?/), d = rows(k, 1)[0] || ["", ""]; bg(k, k.second); pattern(k, k.w.pattern, alpha(fg(k.second, k), 0.09)); const x = 130 * u, w = W - 260 * u, y = 120 * u, h = H * 0.74; [3, 2, 1].forEach((q) => { ctx.fillStyle = mix("#FBF8F0", "#000", q * 0.05); ctx.fillRect(x + q * 5 * u, y + q * 9 * u, w, h); });
    sheet(k, x, y, w, h, "#FCFAF3", { torn: 5 * u, sides: "b", inside: () => { const b = contrast(k.main, "#FCFAF3") > 2 ? k.main : k.ink; ctx.fillStyle = b; ctx.fillRect(x, y, w, 190 * u); fit(ctx, (k.s.kicker || k.w.name).toUpperCase(), { x: x + 40 * u, y: y + 84 * u, w: w - 80 * u, h: 84 * u, family: k.T.head, weight: k.T.hw, size: 66 * u, min: 30 * u, lh: 1, color: fg(b, k), align: "center", valign: "middle", maxLines: 1 }); const big = st ? st[0].trim() : d[1] || d[0] || ""; let yy = y + 214 * u; if (big && big.length < 12) { const z = fit(ctx, big, { x: x + 40 * u, y: yy, w: w - 80 * u, h: h * 0.32, family: k.T.head, weight: k.T.hw, caps: k.T.caps, size: 300 * u, min: 90 * u, lh: 1, color: b, align: "center", valign: "middle", maxLines: 1 }); yy += h * 0.33; } const t = D(k, k.s.title, { x: x + 56 * u, y: yy, w: w - 112 * u, h: (y + h - yy) * 0.62 }, { color: "#1D1B19", em: b, emBox: null, align: "center", valign: "middle", size: 92 * u }); Tx(k, k.s.body, { x: x + 70 * u, y: t.bottom + 14 * u, w: w - 140 * u, h: y + h - t.bottom - 50 * u }, { color: "#3A3632", align: "center", size: 33 * u }); } });
    [0.25, 0.75].forEach((q) => { ctx.fillStyle = "#2A2724"; rr(ctx, x + w * q - 14 * u, y - 46 * u, 28 * u, 96 * u, 14 * u); ctx.fill(); ctx.fillStyle = "#8A857C"; rr(ctx, x + w * q - 8 * u, y - 42 * u, 8 * u, 84 * u, 4 * u); ctx.fill(); }); foot(k, k.second);
  } };

  // ---------- price tag
  F.tag = { name: "Tag", draw(k) {
    const { ctx, W, H, u } = k; bg(k, k.main); pattern(k, k.w.pattern, alpha(fg(k.main, k), 0.12)); ctx.save(); ctx.translate(W / 2, H * 0.5); ctx.rotate(-0.07); const w = W * 0.74, h = H * 0.7, x = -w / 2, y = -h / 2 + 30 * u; ctx.strokeStyle = fg(k.main, k); ctx.lineWidth = 6 * u; ctx.beginPath(); ctx.moveTo(0, y + 74 * u); ctx.bezierCurveTo(-60 * u, y - 90 * u, 140 * u, y - 130 * u, 70 * u, -H); ctx.stroke(); ctx.shadowColor = "rgba(0,0,0,.32)"; ctx.shadowBlur = 44 * u; ctx.shadowOffsetY = 18 * u; ctx.fillStyle = k.paper; const c = 130 * u; ctx.beginPath(); ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + c); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + c); ctx.closePath(); ctx.fill(); ctx.shadowColor = "transparent"; ctx.save(); ctx.clip(); surface(k, "kraft", k.paper, x, y, w, h); ctx.restore(); ctx.fillStyle = k.main; ctx.beginPath(); ctx.arc(0, y + 74 * u, 26 * u, 0, 7); ctx.fill(); ctx.strokeStyle = alpha(k.ink, 0.55); ctx.lineWidth = 8 * u; ctx.stroke();
    ctx.strokeStyle = alpha(fg(k.paper, k), 0.5); ctx.lineWidth = 3 * u; ctx.setLineDash([14 * u, 10 * u]); ctx.strokeRect(x + 36 * u, y + c + 20 * u, w - 72 * u, h - c - 56 * u); ctx.setLineDash([]); k.ctx.save(); const ix = x + 74 * u, iw = w - 148 * u; brand(k, 0, y + c + 52 * u, 52 * u, fg(k.paper, k), "center"); const pic = k.img && k.cut; if (pic) photo(k, { x: ix + iw * 0.2, y: y + c + 110 * u, w: iw * 0.6, h: h * 0.28 }, {}); else draw(k, 0, 0, y + c + (H < W * 1.1 ? 180 : 210) * u, (H < W * 1.1 ? 120 : 170) * u, { color: contrast(k.main, k.paper) > 1.8 ? k.main : k.ink }); const ty = y + c + (pic ? 120 * u + h * 0.28 : H < W * 1.1 ? 256 * u : 320 * u); const t = D(k, k.s.title, { x: ix, y: ty, w: iw, h: h * 0.3 }, { align: "center", valign: "middle", size: 96 * u }); Tx(k, k.s.body, { x: ix, y: t.bottom + 16 * u, w: iw, h: y + h - 60 * u - t.bottom - 16 * u }, { align: "center", size: 32 * u, valign: "middle" }); ctx.restore(); ctx.restore(); if (k.hit) k.hit = { x: W * 0.2, y: H * 0.3, w: W * 0.6, h: H * 0.3 }; if (k.s.cta) cta(k, k.s.cta, W / 2, H - 112 * u, k.accent, "center");
  } };

  // ---------- magazine cover
  F.magazine = { name: "Magazine", needs: "photo", draw(k) {
    const { ctx, W, H, u, m } = k, d = rows(k, 3); if (!k.img) return F.poster.draw(k); bg(k, k.second); if (k.cut) { burst(k, W / 2, H * 0.56, W, 20, alpha(k.main, 0.35)); photo(k, { x: W * 0.12, y: H * 0.24, w: W * 0.76, h: H * 0.64 }, {}); } else { photo(k, { x: 0, y: 0, w: W, h: H }, { mask: "rect", treat: k.w.treat === "halftone" ? "warm" : k.w.treat }); const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "rgba(0,0,0,.45)"); g.addColorStop(0.28, "rgba(0,0,0,0)"); g.addColorStop(0.5, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.8)"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    const base = k.cut ? k.second : "#151210", f = k.cut ? fg(base, k) : "#FFFFFF", hi = k.cut ? em(base, k) : [k.accent, k.second, k.main].sort((a, b) => lum(b) - lum(a))[0]; fit(ctx, k.brand, { x: m * 0.7, y: 44 * u, w: W - m * 1.4, h: H * 0.16, family: k.T.head, weight: k.T.hw, caps: true, size: 250 * u, min: 70 * u, lh: 0.95, color: hi, align: "center", valign: "middle", maxLines: 1 }); if (k.cut) photo(k, { x: W * 0.12, y: H * 0.24, w: W * 0.76, h: H * 0.6 }, {});
    const t = D(k, k.s.title, { x: m, y: H * 0.6, w: W * 0.82, h: H * 0.235, valign: "bottom" }, { color: f, em: hi, emBox: null, bg: base, size: 122 * u }); Lb(k, k.s.kicker, m, t.top - 46 * u, W * 0.7, { color: hi }); Tx(k, k.s.body, { x: m, y: t.bottom + 14 * u, w: W * 0.74, h: H * 0.95 - t.bottom }, { color: f, size: 33 * u }); if (has(k)) d.slice(0, 2).forEach(([a, b], i) => { const x = b ? `${a}: ${b}` : a, y = H * (0.27 + i * 0.095); ctx.font = `700 ${29 * u}px ${k.T.body}${NOTO}`; const lw = Math.min(W * 0.36, ctx.measureText(x).width + 4 * u), box = { x: m, y, w: lw, h: H * 0.08 }, o = { weight: 700, size: 29 * u, bg: k.main }, r = Tx(k, x, box, { ...o, draw: false }); ctx.fillStyle = k.main; ctx.fillRect(0, y - 14 * u, m + lw + 22 * u, r.height + 24 * u); Tx(k, x, box, o); }); if (k.s.cta) { const cw = 170 * u; ctx.fillStyle = k.accent; burst(k, W - m - cw * 0.4, H * 0.46, cw * 0.72, 16, k.accent); ctx.beginPath(); ctx.arc(W - m - cw * 0.4, H * 0.46, cw * 0.6, 0, 7); ctx.fill(); fit(ctx, k.s.cta, { x: W - m - cw * 0.86, y: H * 0.46 - 60 * u, w: cw * 0.92, h: 120 * u, family: k.T.body, weight: 700, size: 32 * u, min: 18 * u, lh: 1.1, color: fg(k.accent, k), align: "center", valign: "middle" }); }
  } };

  // ---------- blueprint
  F.blueprint = { name: "Blueprint", draw(k) {
    const { ctx, W, H, u, m } = k, B = lum(k.main) < 0.2 ? k.main : mix(k.main, "#0B2545", 0.55), L = "#F4F8FF", d = rows(k, 4); surface(k, "blueprint", B); ctx.strokeStyle = alpha(L, 0.75); ctx.lineWidth = 4 * u; ctx.strokeRect(44 * u, 44 * u, W - 88 * u, H - 88 * u); const t = even(ctx, k.s.title, { x: m + 10 * u, y: 96 * u, w: W - 2 * m - 20 * u, h: H * 0.21, family: k.T.head, weight: k.T.hw, caps: k.T.caps, track: k.T.tight, lh: k.T.lh, size: 106 * u, min: 38 * u, color: L, em: lum(k.accent) > 0.25 ? k.accent : "#FFD166" }); const cx = W / 2, cy = H * 0.53, r = Math.min(W * 0.2, H * 0.165); ctx.setLineDash([12 * u, 9 * u]); ctx.lineWidth = 2.5 * u; ctx.beginPath(); ctx.arc(cx, cy, r * 1.22, 0, 7); ctx.stroke(); [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(cx + a * r * 0.3, cy + b * r * 0.3); ctx.lineTo(cx + a * r * 1.45, cy + b * r * 1.45); ctx.stroke(); }); ctx.setLineDash([]);
    if (k.img && k.cut) photo(k, { x: cx - r, y: cy - r, w: r * 2, h: r * 2 }, {}); else draw(k, 0, cx, cy, r * 2, { color: L, line: true }); const spots = [[-1, -0.7], [1, -0.7], [-1, 0.75], [1, 0.75]]; d.forEach(([a, b], i) => { const [sx, sy] = spots[i], tx = sx < 0 ? m : cx + r * 1.36, tw = cx - r * 1.36 - m, ty = cy + sy * r * 1.15; ctx.strokeStyle = alpha(L, 0.8); ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.moveTo(cx + sx * r * 0.72, cy + sy * r * 0.62); ctx.lineTo(sx < 0 ? tx + tw + 6 * u : tx - 6 * u, ty); ctx.stroke(); ctx.fillStyle = L; ctx.beginPath(); ctx.arc(cx + sx * r * 0.72, cy + sy * r * 0.62, 8 * u, 0, 7); ctx.fill(); fit(ctx, b ? `${a}: ${b}` : a, { x: tx, y: ty - 84 * u, w: tw, h: 168 * u, family: k.T.body, weight: 700, size: 31 * u, min: 19 * u, lh: 1.2, color: L, align: sx < 0 ? "right" : "left", valign: "middle" }); });
    Tx(k, has(k) ? k.s.body : "", { x: m + 10 * u, y: Math.min(H * 0.78, H - 270 * u), w: W - 2 * m - 20 * u, h: Math.min(H * 0.085, 94 * u) }, { color: L, size: 35 * u, align: "center" }); ctx.strokeStyle = alpha(L, 0.75); ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.moveTo(44 * u, H - 160 * u); ctx.lineTo(W - 44 * u, H - 160 * u); ctx.stroke(); brand(k, m + 10 * u, H - 128 * u, 52 * u, L); if (k.s.cta) cta(k, k.s.cta, W - m - 10 * u, H - 140 * u, lum(k.accent) > 0.25 ? k.accent : "#FFD166", "right"); else Lb(k, k.s.kicker, W * 0.5, H - 118 * u, W * 0.5 - m - 10 * u, { color: L, align: "right" });
  } };

  // ---------- route: steps along a road
  F.route = { name: "Route", needs: "details", draw(k) {
    const { ctx, W, H, u, m } = k, d = rows(k, 4); bg(k, k.paper); const t = D(k, k.s.title, { x: m, y: 110 * u, w: W - 2 * m, h: H * 0.22 }, { size: 118 * u }); Lb(k, k.s.kicker, m, 64 * u, W * 0.7); const top = Math.max(t.bottom + 50 * u, H * 0.34), bot = H - 190 * u, n = Math.max(2, d.length), rd = contrast(k.main, k.paper) > 1.5 ? k.main : k.ink; const pt = (q) => [W * (0.5 + 0.27 * Math.cos(Math.PI * (q * n - 0.35))), top + q * (bot - top)]; ctx.lineCap = "round"; ctx.strokeStyle = rd; ctx.lineWidth = 64 * u; ctx.beginPath(); for (let q = 0; q <= 1.001; q += 0.01) { const [a, b] = pt(q); ctx[q ? "lineTo" : "moveTo"](a, b); } ctx.stroke(); ctx.strokeStyle = k.paper; ctx.lineWidth = 5 * u; ctx.setLineDash([22 * u, 22 * u]); ctx.stroke(); ctx.setLineDash([]);
    d.forEach(([a, b], i) => { const q = (i + 0.35) / n, [px, py] = pt(q), left = px > W / 2, bw = W * 0.5, bx = left ? Math.max(m * 0.6, px - 80 * u - bw) : Math.min(W - m * 0.6 - bw, px + 80 * u); item(k, px, py, () => { sheet(k, bx, py - 62 * u, bw, 124 * u, mix(k.paper, "#FFFFFF", 0.55), { r: 12 * u, rot: (i % 2 ? 1 : -1) * 0.012 }); fit(ctx, b ? `${a}: ${b}` : a, { x: bx + 26 * u, y: py - 54 * u, w: bw - 52 * u, h: 108 * u, family: k.T.body, weight: 700, size: 34 * u, min: 20 * u, lh: 1.18, color: "#1D1B19", valign: "middle" }); ctx.fillStyle = k.accent; ctx.beginPath(); ctx.arc(px, py, 46 * u, 0, 7); ctx.fill(); ctx.strokeStyle = k.paper; ctx.lineWidth = 7 * u; ctx.stroke(); fit(ctx, String(i + 1), { x: px - 40 * u, y: py - 40 * u, w: 80 * u, h: 80 * u, family: k.T.head, weight: k.T.hw, size: 50 * u, lh: 1, color: fg(k.accent, k), align: "center", valign: "middle" }); }); }); const [ex, ey] = pt(1); draw(k, 0, ex, ey + 4 * u, 130 * u, { color: k.accent, second: k.ink }); foot(k, k.paper);
  } };

  // ---------- index / recipe card
  F.card = { name: "Recipe card", needs: "details", draw(k) {
    const { ctx, W, H, u } = k, d = rows(k, 4); bg(k, k.main); pattern(k, k.w.pattern === "none" ? "check" : k.w.pattern, alpha(fg(k.main, k), 0.1)); const x = 76 * u, y = 110 * u, w = W - 152 * u, h = H - 290 * u, P = "#FDFAF1", I = "#24201C"; ctx.fillStyle = mix(P, "#000", 0.08); ctx.fillRect(x + 30 * u, y - 62 * u, w * 0.42, 80 * u); fit(ctx, (k.s.kicker || k.w.name).toUpperCase(), { x: x + 50 * u, y: y - 54 * u, w: w * 0.42 - 40 * u, h: 50 * u, family: k.T.body, weight: 700, size: 27 * u, min: 18 * u, lh: 1.5, color: I, maxLines: 1 }); sheet(k, x, y, w, h, P, { inside: () => { const red = contrast(k.accent, P) > 2 ? k.accent : "#C0392B"; ctx.fillStyle = red; ctx.fillRect(x, y + h * 0.31, w, 5 * u); const t = D(k, k.s.title, { x: x + 56 * u, y: y + 40 * u, w: w - 260 * u, h: h * 0.25 }, { color: I, em: contrast(k.main, P) > 3 ? k.main : red, emBox: null, valign: "middle", size: 96 * u }); draw(k, 0, x + w - 120 * u, y + h * 0.155, 160 * u, { color: contrast(k.main, P) > 1.7 ? k.main : I, second: k.accent }); let yy = y + h * 0.35; const rh = Math.min(150 * u, (y + h * 0.88 - yy) / Math.max(1, d.length)); d.forEach(([a, b], i) => { ctx.fillStyle = contrast(k.main, P) > 1.7 ? k.main : I; ctx.beginPath(); ctx.arc(x + 98 * u, yy + rh / 2, 38 * u, 0, 7); ctx.fill(); fit(ctx, String(i + 1), { x: x + 62 * u, y: yy + rh / 2 - 36 * u, w: 72 * u, h: 72 * u, family: k.T.head, weight: k.T.hw, size: 42 * u, lh: 1, color: fg(contrast(k.main, P) > 1.7 ? k.main : I, k), align: "center", valign: "middle" }); fit(ctx, b ? `${a}: ${b}` : a, { x: x + 164 * u, y: yy, w: w - 220 * u, h: rh * 0.94, family: k.T.body, weight: 400, size: 42 * u, min: 23 * u, lh: 1.2, color: I, valign: "middle" }); ctx.fillStyle = alpha("#5588BB", 0.3); ctx.fillRect(x, yy + rh, w, 2.5 * u); yy += rh; }); Hd(k, has(k) ? bare(k.s.body) : "", { x: x + 56 * u, y: yy + 12 * u, w: w - 112 * u, h: y + h - yy - 26 * u }, { color: red, size: 46 * u, valign: "middle" }); } }); foot(k, k.main);
  } };

  // ---------- sticky notes
  F.stickies = { name: "Sticky notes", needs: "details", draw(k) {
    const { ctx, W, H, u, m } = k, d = rows(k, 4); surface(k, "cork", mix(k.second, "#B98B5A", 0.55)); const cols = [k.accent, k.main, mix(k.accent, "#FFF", 0.5), mix(k.main, "#FFF", 0.55)], base = mix(k.second, "#B98B5A", 0.55); const bx = 100 * u, bw = W - 200 * u; sheet(k, bx, 90 * u, bw, H * 0.36, k.paper, { rot: -0.018, inside: () => { Lb(k, k.s.kicker, bx + 56 * u, 130 * u, bw - 112 * u); const t = D(k, k.s.title, { x: bx + 56 * u, y: 176 * u, w: bw - 112 * u, h: H * 0.2 }, { size: 112 * u }); Tx(k, has(k) ? k.s.body : "", { x: bx + 56 * u, y: t.bottom + 12 * u, w: bw - 112 * u, h: 90 * u + H * 0.36 - t.bottom - 30 * u }, { size: 32 * u }); } }); tape(k, W / 2, 92 * u, 200 * u, -0.03); const n = d.length, s = n > 2 ? W * 0.38 : W * 0.4, gap = n > 2 ? 0.25 : 0.25; d.forEach(([a, b], i) => { const cx = n === 1 ? W / 2 : W * (i % 2 ? 0.72 : 0.28), cy = H * (n > 2 ? 0.56 + Math.floor(i / 2) * 0.225 : 0.67), sz = n > 2 ? Math.min(s, H * 0.205) : s; sheet(k, cx - s / 2, cy - sz / 2, s, sz, cols[i], { rot: [0.04, -0.035, -0.03, 0.045][i], inside: () => Hd(k, b ? `${a}: ${b}` : a, { x: cx - s / 2 + 28 * u, y: cy - sz / 2 + 24 * u, w: s - 56 * u, h: sz - 48 * u }, { bg: cols[i], size: 58 * u, valign: "middle", align: "center" }) }); }); brand(k, m, H - 92 * u, 48 * u, fg(base, k)); if (k.s.cta) cta(k, k.s.cta, W - m, H - 106 * u, k.ink, "right");
  } };

  // ---------- collage
  F.collage = { name: "Collage", needs: "photo", draw(k) {
    const { ctx, W, H, u, m } = k, v = k.v % 2; bg(k, k.paper); ctx.fillStyle = k.main; torn(k, -30 * u, v ? H * 0.42 : -30 * u, W * (v ? 1.1 : 0.72), H * (v ? 0.4 : 0.62), 10 * u); ctx.fill(); ctx.fillStyle = k.accent; ctx.beginPath(); ctx.arc(W * (v ? 0.22 : 0.8), H * 0.2 + 100 * u, W * 0.2, 0, 7); ctx.fill(); pattern(k, "dots", alpha(k.ink, 0.14), W * 0.55, H * 0.52, W * 0.45, H * 0.3); const b = { x: W * 0.17, y: H * 0.11, w: W * 0.66, h: H * 0.47 }; if (k.img) photo(k, b, { mask: k.cut ? null : "torn", tilt: v ? 0.035 : -0.035, sticker: true, frame: k.cut ? null : "#FDFBF5", pad: 18 * u, treat: k.w.treat }); else draw(k, 0, W / 2, H * 0.35, W * 0.6, { color: k.ink, second: k.second, dots: alpha(k.paper, 0.4) }); tape(k, W * 0.28, b.y + 6 * u, 190 * u, -0.5); tape(k, W * 0.74, b.y + b.h * 0.98, 190 * u, -0.45); draw(k, 1, W * 0.88, H * 0.52, 190 * u, { color: k.second, second: k.ink, rot: 0.3 }); draw(k, 2, W * 0.1, H * 0.5, 130 * u, { color: contrast(k.ink, v ? k.main : k.paper) > 1.6 ? k.ink : k.paper, rot: -0.25 });
    ctx.save(); const ty = H * 0.6; sheet(k, 40 * u, ty, W - 110 * u, H * 0.235, mix(k.paper, "#FFF", 0.5), { torn: 8 * u, rot: -0.012, inside: () => D(k, k.s.title, { x: 86 * u, y: ty + 30 * u, w: W - 210 * u, h: H * 0.235 - 60 * u }, { valign: "middle", size: 108 * u, bg: mix(k.paper, "#FFF", 0.5) }) }); ctx.restore(); Hd(k, bare(k.s.body), { x: m, y: H * 0.842, w: W - 2 * m, h: H * 0.055 }, { size: 44 * u, min: 20 * u, weight: 700, valign: "middle", maxLines: 2 }); Lb(k, k.s.kicker, m, 52 * u, W * 0.6, { bg: v ? k.paper : k.main }); foot(k, k.paper);
  } };

  // ---------- painted shop sign
  F.sign = { name: "Shop sign", draw(k) {
    const { ctx, W, H, u, m } = k, v = k.v % 2; bg(k, v ? k.paper : k.second); const base = v ? k.paper : k.second, aw = 92 * u; for (let a = 0; a * aw < W; a++) { ctx.fillStyle = a % 2 ? k.main : "#FBF7EE"; ctx.beginPath(); ctx.moveTo(a * aw, 0); ctx.lineTo((a + 1) * aw, 0); ctx.lineTo((a + 1) * aw, 170 * u); ctx.arc((a + 0.5) * aw, 170 * u, aw / 2, 0, Math.PI); ctx.lineTo(a * aw, 0); ctx.fill(); } const g = ctx.createLinearGradient(0, 0, 0, 260 * u); g.addColorStop(0, "rgba(0,0,0,.22)"); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 220 * u);
    const x = 70 * u, y = (k.tall ? 400 : 270) * u, w = W - 140 * u, sq = H < W * 1.1, h = H * (sq ? 0.4 : 0.47), b = k.main === base ? k.ink : contrast(k.main, base) > 1.5 ? k.main : k.ink; [0.2, 0.8].forEach((q) => { ctx.strokeStyle = k.ink; ctx.lineWidth = 7 * u; ctx.beginPath(); ctx.moveTo(x + w * q, 200 * u); ctx.lineTo(x + w * q, y); ctx.stroke(); }); sheet(k, x, y, w, h, b, { surface: "enamel", r: 20 * u }); ctx.strokeStyle = k.accent; ctx.lineWidth = 10 * u; rr(ctx, x + 24 * u, y + 24 * u, w - 48 * u, h - 48 * u, 12 * u); ctx.stroke(); Lb(k, k.s.kicker, x + 60 * u, y + 56 * u, w - 120 * u, { bg: b, align: "center" }); D(k, k.s.title, { x: x + 64 * u, y: y + 104 * u, w: w - 128 * u, h: h - 160 * u }, { bg: b, align: "center", valign: "middle", size: 140 * u }); const by = y + h + (sq ? 30 : 50) * u, bs = (sq ? 140 : 190) * u; draw(k, 0, W * 0.16, by + 90 * u, bs, { color: b, second: k.accent }); draw(k, 1, W * 0.84, by + 90 * u, bs, { color: b, second: k.accent }); Tx(k, k.s.body, { x: W * 0.27, y: by, w: W * 0.46, h: (sq ? 170 : 190) * u }, { bg: base, align: "center", valign: "middle", weight: 700, size: 36 * u }); foot(k, base);
  } };

  // ---------- chalkboard
  F.chalk = { name: "Chalkboard", draw(k) {
    const { ctx, W, H, u } = k, B = mix(k.ink, "#1F3A2E", 0.72), C2 = "#F6F2E8", d = has(k) ? rows(k, 4) : [], hi = [k.accent, k.second, k.main].sort((a, b) => contrast(b, B) - contrast(a, B))[0]; surface(k, "kraft", mix("#8A5A32", k.second, 0.2)); const x = 56 * u, y = 56 * u, w = W - 112 * u, h = H - 112 * u; sheet(k, x, y, w, h, B, { surface: "chalk", r: 8 * u }); const ix = x + 64 * u, iw = w - 128 * u; if (k.s.kicker) Hd(k, k.s.kicker, { x: ix, y: y + 54 * u, w: iw, h: 66 * u }, { color: alpha(C2, 0.85), size: 52 * u, align: "center", maxLines: 1 }); const t = fit(ctx, k.s.title, { x: ix, y: y + 130 * u, w: iw, h: h * (d.length ? 0.33 : 0.42), family: k.T.hand, weight: 700, size: 150 * u, min: 52 * u, lh: 1.08, color: C2, em: hi, align: "center", valign: "middle" }); ctx.strokeStyle = alpha(C2, 0.7); ctx.lineWidth = 5 * u; ctx.beginPath(); for (let a = 0; a <= iw; a += 14 * u) ctx.lineTo(ix + a, t.bottom + 34 * u + Math.sin(a / (34 * u)) * 5 * u); ctx.stroke(); let yy = t.bottom + 70 * u; const end = y + h - 190 * u; if (d.length) { const rh = Math.min(110 * u, (end - yy) / d.length); d.forEach(([a, b]) => { fit(ctx, a, { x: ix, y: yy, w: b ? iw * 0.66 : iw, h: rh, family: k.T.hand, weight: 400, size: 58 * u, min: 30 * u, lh: 1.08, color: C2, valign: "middle" }); if (b) fit(ctx, b, { x: ix + iw * 0.68, y: yy, w: iw * 0.32, h: rh, family: k.T.hand, weight: 700, size: 58 * u, min: 28 * u, lh: 1.08, color: hi, align: "right", valign: "middle" }); yy += rh; }); } else { draw(k, 0, W / 2, yy + (end - yy) * 0.3, Math.min(230 * u, (end - yy) * 0.55), { color: C2, line: true }); Hd(k, bare(k.s.body), { x: ix, y: yy + (end - yy) * 0.6, w: iw, h: (end - yy) * 0.4 }, { color: C2, size: 56 * u, align: "center", valign: "middle" }); } if (d.length) Hd(k, bare(k.s.body), { x: ix, y: end + 6 * u, w: iw * (k.s.cta ? 0.62 : 1), h: 120 * u }, { color: alpha(C2, 0.9), size: 46 * u, valign: "middle" }); brand(k, d.length && k.s.body ? ix + iw : W / 2, y + h - 92 * u, 48 * u, hi, d.length && k.s.body ? "right" : "center");
  } };

  // ================================================================== things from Indian life
  // ---------- cricket scoreboard
  F.cricket = { name: "Scoreboard", needs: "details", draw(k) {
    const { ctx, W, H, u, m } = k, d = rows(k, 4), B = lum(k.ink) < 0.12 ? mix(k.ink, "#0F2A1E", 0.5) : "#10241C", hi = [k.accent, "#F4C542"].find((c) => contrast(c, B) > 5) || "#F4C542"; bg(k, k.second); pattern(k, "sun", alpha(fg(k.second, k), 0.08));
    [0.16, 0.84].forEach((q) => { ctx.fillStyle = mix(k.ink, "#555", 0.25); ctx.fillRect(W * q - 12 * u, H * 0.5, 24 * u, H * 0.5); }); ctx.fillStyle = k.main; ctx.fillRect(0, H - 210 * u, W, 210 * u); const x = 64 * u, y = 110 * u, w = W - 128 * u, h = H - 350 * u;
    sheet(k, x, y, w, h, B, { surface: "enamel", r: 10 * u, inside: () => { ctx.fillStyle = alpha("#FFF", 0.1); ctx.fillRect(x, y, w, 96 * u); fit(ctx, (k.s.kicker || k.brand).toUpperCase(), { x: x + 50 * u, y: y + 26 * u, w: w - 100 * u, h: 50 * u, family: k.T.body, weight: 700, size: 36 * u, min: 20 * u, lh: 1.2, track: 0.12, color: "#FFF", align: "center", maxLines: 1 });
      const t = D(k, k.s.title, { x: x + 50 * u, y: y + 130 * u, w: w - 100 * u, h: h * 0.36 }, { bg: B, color: "#FBF7EC", em: hi, emBox: null, align: "center", valign: "middle", size: 120 * u }); let yy = y + 150 * u + h * 0.37; const rh = Math.min(112 * u, (y + h - 30 * u - yy) / Math.max(1, d.length));
      d.forEach(([a, b]) => { fit(ctx, a.toUpperCase(), { x: x + 54 * u, y: yy, w: w * 0.5, h: rh, family: k.T.body, weight: 700, size: 36 * u, min: 20 * u, lh: 1.1, color: "#EDE7D6", valign: "middle" }); const v = (b || "").toUpperCase().slice(0, 9), cw = Math.min(56 * u, (w * 0.42) / Math.max(1, v.length)); item(k, x + w * 0.75, yy + rh / 2, () => [...v].forEach((ch, i) => { const cx = x + w - 50 * u - (v.length - i) * cw; ctx.fillStyle = "#070B09"; rr(ctx, cx, yy + rh * 0.12, cw - 6 * u, rh * 0.76, 6 * u); ctx.fill(); ctx.font = `700 ${cw * 0.82}px ${k.T.body}${NOTO}`; ctx.fillStyle = hi; ctx.textAlign = "center"; ctx.fillText(ch, cx + (cw - 6 * u) / 2, yy + rh / 2 + cw * 0.28); ctx.textAlign = "left"; ctx.fillStyle = "rgba(255,255,255,.12)"; ctx.fillRect(cx, yy + rh / 2 - u, cw - 6 * u, 2 * u); })); yy += rh; }); } });
    foot(k, k.main);
  } };

  // ---------- painted truck back
  F.truck = { name: "Truck art", draw(k) {
    const { ctx, W, H, u } = k, A1 = k.accent, base = k.main, fr = 54 * u; bg(k, base); const edge = (x, y, w, h, n, vert) => { for (let i = 0; i < n; i++) { const q = vert ? h / n : w / n; ctx.fillStyle = [A1, k.paper, k.second][i % 3]; ctx.beginPath(); if (vert) { ctx.moveTo(x, y + i * q); ctx.lineTo(x + w, y + (i + 0.5) * q); ctx.lineTo(x, y + (i + 1) * q); } else { ctx.moveTo(x + i * q, y); ctx.lineTo(x + (i + 0.5) * q, y + h); ctx.lineTo(x + (i + 1) * q, y); } ctx.fill(); } };
    const bh = 220 * u, ph = H - bh; ctx.strokeStyle = k.ink; ctx.lineWidth = 12 * u; ctx.strokeRect(26 * u, 26 * u, W - 52 * u, ph - 52 * u); ctx.strokeStyle = A1; ctx.lineWidth = 7 * u; ctx.strokeRect(44 * u, 44 * u, W - 88 * u, ph - 88 * u); edge(52 * u, 52 * u, W - 104 * u, 38 * u, 19); ctx.save(); ctx.translate(0, ph); ctx.scale(1, -1); edge(52 * u, 52 * u, W - 104 * u, 38 * u, 19); ctx.restore();
    const cy = ph * 0.3, r = Math.min(W * 0.17, (cy - 104 * u) / 1.6); [12, 8].forEach((n, q) => { for (let i = 0; i < n; i++) { ctx.save(); ctx.translate(W / 2, cy); ctx.rotate((i / n) * Math.PI * 2 + clock() * (q ? -0.12 : 0.12)); ctx.fillStyle = q ? k.second : A1; ctx.strokeStyle = k.ink; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.ellipse(0, -r * (q ? 0.92 : 1.12), r * 0.28, r * 0.46, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.restore(); } }); ctx.fillStyle = k.paper; ctx.beginPath(); ctx.arc(W / 2, cy, r * 0.8, 0, 7); ctx.fill(); ctx.strokeStyle = k.ink; ctx.lineWidth = 6 * u; ctx.stroke(); if (k.img && k.cut) photo(k, { x: W / 2 - r, y: cy - r, w: r * 2, h: r * 2 }, {}); else draw(k, 0, W / 2, cy, r * 1.15, { color: contrast(base, k.paper) > 1.8 ? base : k.ink, second: A1, shift: 6 * u });
    draw(k, 1, W * 0.15, cy, 150 * u, { color: k.paper, second: k.ink }); draw(k, 1, W * 0.85, cy, 150 * u, { color: k.paper, second: k.ink, flip: true });
    const t = D(k, k.s.title, { x: 100 * u, y: ph * 0.53, w: W - 200 * u, h: ph * 0.27 }, { bg: base, align: "center", valign: "middle", size: 126 * u }); Tx(k, k.s.body, { x: 120 * u, y: t.bottom + 14 * u, w: W - 240 * u, h: Math.max(40 * u, ph - 108 * u - t.bottom - 14 * u) }, { bg: base, align: "center", weight: 700, size: 33 * u, valign: "middle" });
    ctx.fillStyle = k.ink; ctx.fillRect(0, ph, W, bh); ctx.save(); ctx.beginPath(); ctx.rect(0, ph, W, 34 * u); ctx.clip(); for (let a = -60 * u; a < W; a += 64 * u) { ctx.fillStyle = A1; ctx.beginPath(); ctx.moveTo(a, ph + 34 * u); ctx.lineTo(a + 32 * u, ph); ctx.lineTo(a + 64 * u, ph); ctx.lineTo(a + 32 * u, ph + 34 * u); ctx.fill(); } ctx.restore(); ctx.fillStyle = "#FBF7EE"; rr(ctx, 70 * u, ph + 74 * u, W * 0.46, 104 * u, 12 * u); ctx.fill(); brand(k, 70 * u + W * 0.23, ph + 96 * u, 60 * u, "#16130F", "center"); if (k.s.cta) cta(k, k.s.cta, W - 70 * u, ph + 92 * u, A1, "right"); else [0.72, 0.86].forEach((q) => { ctx.fillStyle = "#C0392B"; ctx.beginPath(); ctx.arc(W * q, ph + 126 * u, 40 * u, 0, 7); ctx.fill(); });
  } };

  // ---------- cassette
  F.cassette = { name: "Cassette", draw(k) {
    const { ctx, W, H, u, m } = k, d = has(k) ? rows(k, 3) : []; bg(k, k.second); pattern(k, k.w.pattern, alpha(fg(k.second, k), 0.09)); const w = W - 120 * u, h = w * 0.64, x = 60 * u, y = H * (H < W * 1.1 ? 0.1 : 0.14), P = mix(k.paper, "#FFF", 0.3), I = fg(P, k);
    sheet(k, x, y, w, h, mix(k.ink, "#000", 0.2), { surface: "riso", r: 34 * u, rot: -0.02, inside: () => { const lx = x + 60 * u, lw = w - 120 * u, lh = h * 0.7; ctx.fillStyle = P; rr(ctx, lx, y + 46 * u, lw, lh, 18 * u); ctx.fill(); ctx.fillStyle = k.main; ctx.fillRect(lx, y + 46 * u + lh * 0.52, lw, lh * 0.11); ctx.fillStyle = k.accent; ctx.fillRect(lx, y + 46 * u + lh * 0.63, lw, lh * 0.07);
      fit(ctx, "A", { x: lx + 24 * u, y: y + 64 * u, w: 70 * u, h: 80 * u, family: k.T.head, weight: k.T.hw, size: 70 * u, lh: 1, color: contrast(k.main, P) > 2.5 ? k.main : I, maxLines: 1 }); Hd(k, k.s.title, { x: lx + 110 * u, y: y + 60 * u, w: lw - 140 * u, h: lh * 0.48 }, { color: I, em: contrast(k.main, P) > 3 ? k.main : I, size: 82 * u, min: 34 * u, weight: 700, valign: "middle" });
      const wy = y + 46 * u + lh * 0.84, ww = lw * 0.52; ctx.fillStyle = "#1A1715"; rr(ctx, x + w / 2 - ww / 2, wy - 62 * u, ww, 124 * u, 62 * u); ctx.fill(); [-1, 1].forEach((q) => { ctx.save(); ctx.translate(x + w / 2 + q * ww * 0.32, wy); ctx.rotate(clock() * 2.4); ctx.fillStyle = "#F3EEE2"; ctx.beginPath(); ctx.arc(0, 0, 46 * u, 0, 7); ctx.fill(); ctx.fillStyle = "#1A1715"; for (let i = 0; i < 6; i++) { ctx.rotate(Math.PI / 3); ctx.fillRect(-6 * u, 14 * u, 12 * u, 24 * u); } ctx.beginPath(); ctx.arc(0, 0, 14 * u, 0, 7); ctx.fill(); ctx.restore(); }); ctx.fillStyle = alpha("#FFF", 0.1); ctx.beginPath(); ctx.moveTo(x + w * 0.2, y + h); ctx.lineTo(x + w * 0.25, y + h - 70 * u); ctx.lineTo(x + w * 0.75, y + h - 70 * u); ctx.lineTo(x + w * 0.8, y + h); ctx.fill(); } });
    let yy = y + h + 56 * u; const end = H - 170 * u; Lb(k, k.s.kicker, m, yy, W - 2 * m, { bg: k.second }); yy += k.s.kicker ? 54 * u : 0; if (d.length) { const rh = Math.min(92 * u, (end - yy) / (d.length + 1)); d.forEach(([a, b], i) => { fit(ctx, `${i + 1}.  ${b ? `${a}, ${b}` : a}`, { x: m, y: yy, w: W - 2 * m, h: rh, family: k.T.body, weight: 700, size: 42 * u, min: 23 * u, lh: 1.15, color: fg(k.second, k), valign: "middle" }); yy += rh; }); } Tx(k, k.s.body, { x: m, y: yy, w: W - 2 * m, h: end - yy }, { bg: k.second, size: 40 * u, weight: d.length ? 400 : 700 }); foot(k, k.second);
  } };

  // ---------- hand-painted cinema poster
  F.film = { name: "Film poster", draw(k) {
    const { ctx, W, H, u, m } = k, B = k.main, f = fg(B, k), hi = [k.accent, k.paper, k.second].find((c) => contrast(c, B) > 2.2) || f; surface(k, "riso", B); const cy = H * 0.36; burst(k, W / 2, cy, Math.hypot(W, H), 22, alpha(mix(B, hi, 0.45), 0.7)); const g = ctx.createRadialGradient(W / 2, cy, 0, W / 2, cy, W * 0.6); g.addColorStop(0, alpha(hi, 0.75)); g.addColorStop(1, alpha(hi, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const sz = Math.min(W * 0.62, H * 0.44); if (k.img) photo(k, k.cut ? { x: W * 0.16, y: H * 0.13, w: W * 0.68, h: H * 0.46 } : { x: W / 2 - sz * 0.58, y: cy - sz * 0.52, w: sz * 1.16, h: sz * 1.04 }, { mask: "arch", sticker: true, frame: k.cut ? null : k.paper, pad: 14 * u }); else draw(k, 0, W / 2, cy, sz, { color: contrast(k.ink, mix(B, hi, 0.6)) > 2 ? k.ink : k.paper, second: k.second, shift: 14 * u, dots: alpha(k.paper, 0.3) });
    const bg2 = ctx.createLinearGradient(0, H * 0.5, 0, H); bg2.addColorStop(0, alpha(k.ink, 0)); bg2.addColorStop(0.45, alpha(k.ink, 0.92)); bg2.addColorStop(1, k.ink); ctx.fillStyle = bg2; ctx.fillRect(0, H * 0.5, W, H * 0.5); Lb(k, k.s.kicker || k.w.name, m, 60 * u, W - 2 * m, { color: f, align: "center", size: 30 });
    const tt = { x: m * 0.8, y: H * (H < W * 1.1 ? 0.53 : 0.57), w: W - m * 1.6, h: H * (H < W * 1.1 ? 0.2 : 0.235), valign: "middle", align: "center" }, hi2 = [k.accent, k.second, k.main].find((c) => contrast(c, k.ink) > 3) || k.paper; const t = D(k, k.s.title, tt, { color: k.paper, em: hi2, emBox: null, bg: k.ink, size: 150 * u, plain: true }); ctx.fillStyle = hi2; ctx.fillRect(W / 2 - 90 * u, t.bottom + 18 * u, 180 * u, 6 * u);
    Tx(k, k.s.body, { x: m, y: t.bottom + 40 * u, w: W - 2 * m, h: H - 150 * u - t.bottom - 40 * u }, { color: alpha(k.paper, 0.92), align: "center", size: 34 * u }); foot(k, k.ink, { ctaBg: hi2 });
  } };

  // ---------- LED destination board on a bus
  F.led = { name: "Bus board", draw(k) {
    const { ctx, W, H, u, m } = k, bc = contrast(k.main, k.second) > 1.4 ? k.main : k.ink; bg(k, k.second); pattern(k, "stripe", alpha(fg(k.second, k), 0.06)); const x = 60 * u, w = W - 120 * u, y = H * 0.08, h = H * 0.74, led = ["#FFB52E", k.accent].find((c) => lum(c) > 0.4) || "#FFB52E"; const sw = live() ? Math.sin(A.t * 9) * 2 * u * Math.max(0, 1 - A.t / 1.2) : 0; ctx.save(); ctx.translate(0, sw);
    ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.beginPath(); ctx.ellipse(W / 2, y + h + 26 * u, w * 0.48, 34 * u, 0, 0, 7); ctx.fill(); ctx.fillStyle = "#15120F"; [0.14, 0.86].forEach((q) => { rr(ctx, x + w * q - 60 * u, y + h - 50 * u, 120 * u, 90 * u, 24 * u); ctx.fill(); }); sheet(k, x, y, w, h, bc, { surface: "enamel", r: 60 * u }); const lh = h * 0.44; ctx.fillStyle = "#0B0A09"; rr(ctx, x + 40 * u, y + 44 * u, w - 80 * u, lh, 20 * u); ctx.fill();
    const indic = /[\u0900-\u0DFF]/.test(k.s.title || ""); const t = even(ctx, bare(k.s.title).toUpperCase(), { x: x + 78 * u, y: y + 70 * u, w: w - 156 * u, h: lh - 52 * u, family: indic ? k.T.body : "'VT323'", weight: indic ? 700 : 400, size: 150 * u, min: 56 * u, lh: indic ? 1.3 : 0.86, color: led, align: "center", valign: "middle" });
    ctx.save(); rr(ctx, x + 40 * u, y + 44 * u, w - 80 * u, lh, 20 * u); ctx.clip(); ctx.fillStyle = "rgba(11,10,9,.42)"; for (let a = 0; a < w; a += 7 * u) ctx.fillRect(x + a, y, 1.8 * u, lh + 60 * u); for (let a = 0; a < lh + 60 * u; a += 7 * u) ctx.fillRect(x, y + a, w, 1.8 * u); ctx.restore();
    const gy = y + lh + 76 * u, gh = h - lh - 240 * u; ctx.fillStyle = mix(k.paper, "#9FC3CF", 0.5); rr(ctx, x + 40 * u, gy, w - 80 * u, gh, 24 * u); ctx.fill(); ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.beginPath(); ctx.moveTo(x + 120 * u, gy + gh); ctx.lineTo(x + 240 * u, gy); ctx.lineTo(x + 330 * u, gy); ctx.lineTo(x + 210 * u, gy + gh); ctx.fill(); draw(k, 0, x + w * 0.76, gy + gh * 0.58, Math.min(gh * 0.84, 220 * u), { color: k.ink, second: k.accent }); Lb(k, k.s.kicker, x + 80 * u, gy + gh - 56 * u, w * 0.5, { color: "#16130F" });
    const py = y + h - 136 * u; [0.1, 0.9].forEach((q) => { ctx.fillStyle = "#FFF3C9"; ctx.beginPath(); ctx.arc(x + w * q, py + 40 * u, 44 * u, 0, 7); ctx.fill(); ctx.strokeStyle = k.ink; ctx.lineWidth = 8 * u; ctx.stroke(); }); ctx.fillStyle = "#FBF7EE"; rr(ctx, W / 2 - 220 * u, py, 440 * u, 84 * u, 10 * u); ctx.fill(); brand(k, W / 2, py + 16 * u, 52 * u, "#16130F", "center"); ctx.restore();
    Tx(k, k.s.body, { x: m, y: y + h + 56 * u, w: W * (k.s.cta ? 0.58 : 0.84), h: H - y - h - 90 * u }, { bg: k.second, weight: 700, size: 34 * u, valign: "middle" }); if (k.s.cta) cta(k, k.s.cta, W - m, H - 128 * u, contrast(k.accent, k.second) > 1.5 ? k.accent : k.ink, "right");
  } };

  // ---------- school report card
  F.report = { name: "Report card", needs: "details", draw(k) {
    const { ctx, W, H, u } = k, d = rows(k, 4), P = "#FBF7E8", I = "#23201B", red = contrast(k.accent, P) > 2.6 ? k.accent : "#B83227", mc = contrast(k.main, P) > 3 ? k.main : I; bg(k, k.main); pattern(k, k.w.pattern, alpha(fg(k.main, k), 0.1)); const x = 76 * u, y = 64 * u, w = W - 152 * u, h = H - 240 * u;
    sheet(k, x, y, w, h, P, { rot: 0.01, inside: () => { ctx.strokeStyle = mc; ctx.lineWidth = 6 * u; ctx.strokeRect(x + 28 * u, y + 28 * u, w - 56 * u, h - 56 * u); ctx.lineWidth = 2 * u; ctx.strokeRect(x + 40 * u, y + 40 * u, w - 80 * u, h - 80 * u); fit(ctx, (k.s.kicker || "Report card").toUpperCase(), { x: x + 70 * u, y: y + 66 * u, w: w - 140 * u, h: 44 * u, family: k.T.body, weight: 700, size: 30 * u, min: 20 * u, lh: 1.2, track: 0.16, color: mc, align: "center", maxLines: 1 });
      const t = D(k, k.s.title, { x: x + 80 * u, y: y + 124 * u, w: w - 160 * u, h: h * 0.27 }, { color: I, em: mc, emBox: null, align: "center", valign: "middle", size: 92 * u }); let yy = y + 140 * u + h * 0.28; const rh = Math.min(104 * u, (y + h * 0.8 - yy) / Math.max(1, d.length)), tx = x + 70 * u, tw = w - 140 * u; ctx.strokeStyle = alpha(I, 0.55); ctx.lineWidth = 3 * u; d.forEach(([a, b]) => { ctx.strokeRect(tx, yy, tw, rh); ctx.beginPath(); ctx.moveTo(tx + tw * 0.48, yy); ctx.lineTo(tx + tw * 0.48, yy + rh); ctx.stroke(); fit(ctx, a, { x: tx + 24 * u, y: yy, w: tw * 0.48 - 40 * u, h: rh, family: k.T.body, weight: 700, size: 36 * u, min: 22 * u, lh: 1.12, color: I, valign: "middle" }); Hd(k, b || "", { x: tx + tw * 0.48 + 24 * u, y: yy + 4 * u, w: tw * 0.52 - 44 * u, h: rh - 8 * u }, { color: red, size: 50 * u, valign: "middle" }); yy += rh; });
      Hd(k, has(k) ? bare(k.s.body) : "", { x: tx, y: yy + 14 * u, w: tw, h: y + h - 60 * u - yy - 14 * u }, { color: "#1E3A8A", size: 46 * u, valign: "middle" }); } }); foot(k, k.main);
  } };

  // ---------- wedding-style invitation
  F.invite = { name: "Invitation", draw(k) {
    const { ctx, W, H, u } = k, P = k.paper, a1 = contrast(k.main, P) > 2 ? k.main : k.ink; bg(k, k.main); pattern(k, "jali", alpha(fg(k.main, k), 0.1)); const x = 84 * u, y = 64 * u, w = W - 168 * u, h = H - 128 * u; sheet(k, x, y, w, h, P, { surface: "paper", r: 8 * u, inside: () => { [[30, 7], [48, 3]].forEach(([i, lw]) => { ctx.strokeStyle = lw > 4 ? k.accent : a1; ctx.lineWidth = lw * u; const ix = x + i * u, iy = y + i * u, iw = w - 2 * i * u, ih = h - 2 * i * u, r = 110 * u; ctx.beginPath(); ctx.moveTo(ix, iy + ih); ctx.lineTo(ix, iy + r * 1.6); ctx.quadraticCurveTo(ix, iy + r * 0.8, ix + iw * 0.2, iy + r * 0.62); ctx.quadraticCurveTo(ix + iw * 0.42, iy + r * 0.45, ix + iw / 2, iy); ctx.quadraticCurveTo(ix + iw * 0.58, iy + r * 0.45, ix + iw * 0.8, iy + r * 0.62); ctx.quadraticCurveTo(ix + iw, iy + r * 0.8, ix + iw, iy + r * 1.6); ctx.lineTo(ix + iw, iy + ih); ctx.closePath(); ctx.stroke(); });
      const q = h < w * 1.1 ? 0.76 : 1; draw(k, 0, W / 2, y + 250 * u * q, 190 * u * q, { color: a1, second: k.accent }); Lb(k, k.s.kicker, x + 90 * u, y + 372 * u * q, w - 180 * u, { align: "center", size: 27 }); const t = D(k, k.s.title, { x: x + 100 * u, y: y + 430 * u * q, w: w - 200 * u, h: h * (q < 1 ? 0.24 : 0.32) }, { align: "center", valign: "middle", size: 112 * u, color: a1, emBox: null, plain: true }); const oy = t.bottom + 40 * u; ctx.strokeStyle = k.accent; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.moveTo(W / 2 - 200 * u, oy); ctx.lineTo(W / 2 - 44 * u, oy); ctx.moveTo(W / 2 + 44 * u, oy); ctx.lineTo(W / 2 + 200 * u, oy); ctx.stroke(); draw(k, 1, W / 2, oy, 58 * u, { color: a1 });
      Tx(k, k.s.body, { x: x + 120 * u, y: oy + 34 * u, w: w - 240 * u, h: y + h - (k.s.cta ? 236 : 150) * u - oy - 34 * u }, { align: "center", size: 36 * u, valign: "middle" }); brand(k, W / 2, y + h - (k.s.cta ? 220 : 130) * u, 50 * u, a1, "center"); } }); if (k.s.cta) cta(k, k.s.cta, W / 2, y + h - 148 * u, k.accent, "center");
  } };

  // ---------- chat thread
  F.chat = { name: "Chat", needs: "details", draw(k) {
    const { ctx, W, H, u, m } = k, d = rows(k, 4), B = mix(k.second, k.paper, 0.45); surface(k, "paper", B); pattern(k, "scatter", alpha(fg(B, k), 0.06)); ctx.fillStyle = k.main; ctx.fillRect(0, 0, W, 170 * u); const f = fg(k.main, k); ctx.fillStyle = k.paper; ctx.beginPath(); ctx.arc(m + 44 * u, 92 * u, 50 * u, 0, 7); ctx.fill(); draw(k, 0, m + 44 * u, 92 * u, 62 * u, { color: contrast(k.main, k.paper) > 1.8 ? k.main : k.ink }); fit(ctx, k.s.kicker || k.w.name, { x: m + 124 * u, y: 54 * u, w: W - m * 2 - 150 * u, h: 76 * u, family: k.T.body, weight: 700, size: 44 * u, min: 26 * u, lh: 1.1, color: f, valign: "middle", maxLines: 1 });
    let yy = 210 * u; const lim = H - (k.s.cta || k.s.body ? 250 : 130) * u, show = d.filter((x) => x[0]); const big = fit(ctx, bare(k.s.title), { x: 0, y: 0, w: W * 0.7 - 76 * u, h: H * 0.3, family: k.T.head, weight: k.T.hw, caps: k.T.caps, size: 82 * u, min: 40 * u, lh: Math.max(1.06, k.T.lh), draw: false }), bh = big.height + 74 * u, room = lim - bh - 30 * u; const tall = show.reduce((z, [who, txt], i) => z + fit(ctx, txt || who, { x: 0, y: 0, w: W * 0.6, h: 200 * u, family: k.T.body, weight: 400, size: 40 * u, min: 26 * u, lh: 1.24, draw: false }).height + (txt && i % 3 !== 2 ? 110 : 78) * u, 0); yy += clamp((lim - yy - tall - bh) * 0.42, 0, 260 * u);
    show.forEach(([who, txt], i) => { const t = txt || who, mine = i % 3 === 2, ms = fit(ctx, t, { x: 0, y: 0, w: W * 0.6, h: 200 * u, family: k.T.body, weight: 400, size: 40 * u, min: 26 * u, lh: 1.24, draw: false }), bw = Math.max(240 * u, Math.min(W * 0.66, (ms.wide || W * 0.6) + 64 * u)), h = ms.height + (txt && !mine ? 88 : 56) * u; if (yy + h > room) return; const x = mine ? W - m - bw : m; item(k, x + (mine ? bw : 0), yy + h, () => { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.14)"; ctx.shadowBlur = 16 * u; ctx.shadowOffsetY = 5 * u; ctx.fillStyle = mine ? mix(k.accent, "#FFF", 0.62) : "#FFFDF8"; rr(ctx, x, yy, bw, h, 32 * u); ctx.fill(); ctx.restore(); if (txt && !mine) fit(ctx, who, { x: x + 32 * u, y: yy + 22 * u, w: bw - 64 * u, h: 36 * u, family: k.T.body, weight: 700, size: 27 * u, min: 20 * u, lh: 1.1, color: contrast(k.main, "#FFFDF8") > 3 ? k.main : "#6B4A2A", maxLines: 1 }); fit(ctx, t, { x: x + 32 * u, y: yy + (txt && !mine ? 58 : 26) * u, w: bw - 64 * u, h: 200 * u, family: k.T.body, weight: 400, size: 40 * u, min: 26 * u, lh: 1.24, color: "#211D19" }); }); yy += h + 22 * u; });
    const bw = W * 0.7, bx = W - m - bw; item(k, bx + bw, yy + bh, () => { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.2)"; ctx.shadowBlur = 24 * u; ctx.shadowOffsetY = 8 * u; ctx.fillStyle = k.main; rr(ctx, bx, yy + 8 * u, bw, bh, 40 * u); ctx.fill(); ctx.restore(); fit(ctx, k.s.title, { x: bx + 38 * u, y: yy + 44 * u, w: bw - 76 * u, h: H * 0.3, family: k.T.head, weight: k.T.hw, caps: k.T.caps, size: 82 * u, min: 40 * u, lh: Math.max(1.06, k.T.lh), color: f, em: em(k.main, k) }); });
    Tx(k, k.s.body, { x: m, y: H - 236 * u, w: W - 2 * m, h: 92 * u }, { bg: B, size: 33 * u, weight: 700, valign: "middle" }); foot(k, B);
  } };

  // ---------- comic strip
  F.comic = { name: "Comic", needs: "details", draw(k) {
    const { ctx, W, H, u } = k, d = rows(k, 2), g = 24 * u, x = 48 * u, y = 48 * u, w = W - 96 * u, h = H - 200 * u, top = h * 0.42, I = k.ink; surface(k, "paper", k.paper); const panel = (px, py, pw, ph, c, fn) => item(k, px + pw / 2, py + ph / 2, () => { ctx.save(); ctx.beginPath(); ctx.rect(px, py, pw, ph); ctx.clip(); surface(k, "riso", c, px, py, pw, ph); ctx.fillStyle = alpha(fg(c, k), 0.13); for (let b = 0; b < ph; b += 22 * u) for (let a = 0; a < pw; a += 22 * u) { const r = (b / ph) * 8 * u; ctx.beginPath(); ctx.arc(px + a + ((b / (22 * u)) % 2 ? 11 * u : 0), py + b, r, 0, 7); ctx.fill(); } fn(px, py, pw, ph); ctx.restore(); ctx.strokeStyle = I; ctx.lineWidth = 9 * u; ctx.strokeRect(px, py, pw, ph); });
    const say = (px, py, pw, ph, txt) => { const ms = fit(ctx, txt, { x: 0, y: 0, w: pw - 110 * u, h: ph * 0.34, family: k.T.hand, weight: 700, size: 50 * u, min: 28 * u, lh: 1.1, draw: false }), bh = ms.height + 50 * u; ctx.fillStyle = "#FFFEFA"; ctx.strokeStyle = I; ctx.lineWidth = 6 * u; rr(ctx, px + 28 * u, py + 28 * u, pw - 56 * u, bh, 36 * u); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(px + pw * 0.42, py + 26 * u + bh); ctx.lineTo(px + pw * 0.5, py + 72 * u + bh); ctx.lineTo(px + pw * 0.54, py + 26 * u + bh); ctx.fill(); ctx.beginPath(); ctx.moveTo(px + pw * 0.42, py + 28 * u + bh); ctx.lineTo(px + pw * 0.5, py + 72 * u + bh); ctx.lineTo(px + pw * 0.54, py + 28 * u + bh); ctx.stroke(); fit(ctx, txt, { x: px + 55 * u, y: py + 53 * u, w: pw - 110 * u, h: ph * 0.34, family: k.T.hand, weight: 700, size: 50 * u, min: 28 * u, lh: 1.1, color: "#1D1915", align: "center" }); };
    const cw = (w - g) / 2; [[k.second, 1], [k.accent, 2]].forEach(([c, mj], i) => panel(x + i * (cw + g), y, cw, top, c, (px, py, pw, ph) => { draw(k, mj, px + pw / 2, py + ph * 0.75, Math.min(pw, ph) * 0.5, { color: contrast(k.ink, c) > 2 ? k.ink : k.paper, second: contrast(k.main, c) > 1.3 ? k.main : null }); const r = d[i]; if (r) say(px, py, pw, ph, r[1] ? r[1] : r[0]); }));
    panel(x, y + top + g, w, h - top - g, k.main, (px, py, pw, ph) => { burst(k, px + pw * 0.8, py + ph * 0.7, pw, 18, alpha(fg(k.main, k), 0.1)); draw(k, 0, px + pw * 0.82, py + ph * 0.72, Math.min(pw * 0.34, ph * 0.5), { color: fg(k.main, k), second: contrast(k.accent, k.main) > 1.3 ? k.accent : k.second }); const t = D(k, k.s.title, { x: px + 50 * u, y: py + 46 * u, w: pw - 100 * u, h: ph * 0.5 }, { bg: k.main, size: 112 * u }); Tx(k, k.s.body, { x: px + 50 * u, y: t.bottom + 18 * u, w: pw * 0.58, h: Math.max(50 * u, py + ph - 30 * u - t.bottom - 18 * u) }, { bg: k.main, weight: 700, size: 34 * u }); }); foot(k, k.paper);
  } };

  // ---------- ballot paper
  F.ballot = { name: "Ballot paper", needs: "details", draw(k) {
    const { ctx, W, H, u } = k, d = rows(k, 4), P = mix("#F3EAD2", k.paper, 0.4), I = "#201D18"; bg(k, k.main); pattern(k, k.w.pattern, alpha(fg(k.main, k), 0.09)); const x = 96 * u, y = 60 * u, w = W - 192 * u, h = H - 230 * u, stamp = contrast(k.accent, P) > 2.4 ? k.accent : "#5B2A86"; sheet(k, x, y, w, h, P, { rot: -0.012, surface: "news", inside: () => { Lb(k, k.s.kicker || "Ballot paper", x + 50 * u, y + 44 * u, w - 100 * u, { color: I, align: "center" }); const t = D(k, k.s.title, { x: x + 56 * u, y: y + 96 * u, w: w - 112 * u, h: h * 0.28 }, { bg: P, color: I, em: contrast(k.main, P) > 3 ? k.main : I, emBox: null, align: "center", valign: "middle", size: 90 * u }); ctx.fillStyle = I; let yy = y + 116 * u + h * 0.28; const rh = Math.min(140 * u, (y + h * 0.89 - yy) / Math.max(1, d.length));
      d.forEach(([a, b], i) => { const last = i === d.length - 1; ctx.strokeStyle = I; ctx.lineWidth = 4 * u; ctx.strokeRect(x + 46 * u, yy, w - 92 * u, rh); [0.1, 0.68, 0.84].forEach((q) => { ctx.beginPath(); ctx.moveTo(x + 46 * u + (w - 92 * u) * q, yy); ctx.lineTo(x + 46 * u + (w - 92 * u) * q, yy + rh); ctx.stroke(); }); const bx = x + 46 * u, bw = w - 92 * u; fit(ctx, String(i + 1), { x: bx, y: yy, w: bw * 0.1, h: rh, family: k.T.body, weight: 700, size: 36 * u, lh: 1, color: I, align: "center", valign: "middle" }); fit(ctx, b ? `${a}: ${b}` : a.replace(/^\*\s*/, ""), { x: bx + bw * 0.12, y: yy, w: bw * 0.54, h: rh, family: k.T.body, weight: last ? 700 : 400, size: 38 * u, min: 22 * u, lh: 1.14, color: I, valign: "middle" }); draw(k, last ? 0 : i + 1, bx + bw * 0.76, yy + rh / 2, rh * 0.62, { color: I }); if (last) item(k, bx + bw * 0.92, yy + rh / 2, () => { ctx.save(); ctx.translate(bx + bw * 0.92, yy + rh / 2); ctx.rotate(-0.3); ctx.strokeStyle = stamp; ctx.globalAlpha = 0.9; ctx.lineWidth = 12 * u; ctx.lineCap = "round"; const r = Math.min(rh * 0.34, bw * 0.06); ctx.beginPath(); ctx.arc(0, 0, r * 1.2, 0, 7); ctx.moveTo(-r * 0.6, 0); ctx.lineTo(-r * 0.1, r * 0.5); ctx.lineTo(r * 0.7, -r * 0.55); ctx.stroke(); ctx.restore(); }, "slam"); yy += rh; });
      Hd(k, has(k) ? bare(k.s.body) : "", { x: x + 56 * u, y: yy + 10 * u, w: w - 112 * u, h: Math.max(40 * u, y + h - 26 * u - yy - 10 * u) }, { color: stamp, size: 42 * u, valign: "middle" }); } }); foot(k, k.main);
  } };

  // ---------- search bar and its suggestions
  F.search = { name: "Search", needs: "details", draw(k) {
    const { ctx, W, H, u, m } = k, d = rows(k, 4), B = mix(k.paper, "#FFF", 0.35), I = "#22201C"; surface(k, "paper", B); draw(k, 0, W * 0.5, H * 0.17, Math.min(H * 0.17, 230 * u), { color: contrast(k.main, B) > 1.8 ? k.main : k.ink, second: k.accent }); Lb(k, k.s.kicker, m, 52 * u, W - 2 * m, { bg: B, align: "center" }); const x = m * 0.8, w = W - m * 1.6, y = H * (H < W * 1.1 ? 0.265 : 0.29), big = fit(ctx, bare(k.s.title), { x: 0, y: 0, w: w - 200 * u, h: H * 0.24, family: k.T.head, weight: k.T.hw, caps: k.T.caps, size: 86 * u, min: 40 * u, lh: Math.max(1.06, k.T.lh), draw: false }), bh = big.height + 70 * u, n = d.length, rh = Math.min(104 * u, (H - 262 * u - y - bh - 20 * u) / Math.max(1, n)), th = bh + n * rh + 30 * u;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.18)"; ctx.shadowBlur = 46 * u; ctx.shadowOffsetY = 16 * u; ctx.fillStyle = "#FFFFFF"; rr(ctx, x, y, w, th, 46 * u); ctx.fill(); ctx.restore(); ctx.strokeStyle = alpha(I, 0.14); ctx.lineWidth = 3 * u; ctx.stroke(); const lens = (cx, cy, r, c, lw) => { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.lineCap = "round"; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.moveTo(cx + r * 0.72, cy + r * 0.72); ctx.lineTo(cx + r * 1.6, cy + r * 1.6); ctx.stroke(); }; lens(x + 66 * u, y + bh / 2 - 8 * u, 24 * u, contrast(k.main, "#FFF") > 2 ? k.main : k.ink, 9 * u);
    const t = fit(ctx, k.s.title, { x: x + 130 * u, y: y + 35 * u, w: w - 200 * u, h: H * 0.24, family: k.T.head, weight: k.T.hw, caps: k.T.caps, size: 86 * u, min: 40 * u, lh: Math.max(1.06, k.T.lh), color: I, em: contrast(k.main, "#FFF") > 3 ? k.main : I }); if (!live() || Math.sin(A.t * 7) > 0) { ctx.fillStyle = k.accent; ctx.fillRect(x + w - 60 * u, y + bh / 2 - 34 * u, 6 * u, 68 * u); } ctx.fillStyle = alpha(I, 0.12); ctx.fillRect(x + 40 * u, y + bh, w - 80 * u, 3 * u);
    d.forEach(([a, b], i) => { const yy = y + bh + 10 * u + i * rh; item(k, x + w / 2, yy + rh / 2, () => { lens(x + 66 * u, yy + rh / 2 - 5 * u, 13 * u, alpha(I, 0.45), 5 * u); fit(ctx, b ? `${a} ${b}` : a, { x: x + 130 * u, y: yy, w: w - 190 * u, h: rh, family: k.T.body, weight: 400, size: 41 * u, min: 24 * u, lh: 1.15, color: I, valign: "middle" }); }); }); Tx(k, has(k) ? k.s.body : "", { x: m, y: y + th + 26 * u, w: W - 2 * m, h: H - 140 * u - y - th - 26 * u }, { bg: B, align: "center", size: 35 * u, weight: 700 }); foot(k, B);
  } };

  // ---------- old television
  F.tv = { name: "Television", draw(k) {
    const { ctx, W, H, u, m } = k, sq = H < W * 1.1; bg(k, k.second); pattern(k, k.w.pattern, alpha(fg(k.second, k), 0.1)); const x = 60 * u, w = W - 120 * u, y = sq ? 130 * u : H * 0.15, h = Math.min(H * (sq ? 0.6 : 0.6), w * 0.95), wood = mix(k.ink, "#7A4B2A", 0.5); ctx.strokeStyle = k.ink; ctx.lineWidth = 9 * u; ctx.lineCap = "round"; [[-1, 0.3], [1, 0.26]].forEach(([q, z]) => { ctx.beginPath(); ctx.moveTo(W / 2, y + 10 * u); ctx.lineTo(W / 2 + q * W * z, y - 110 * u); ctx.stroke(); ctx.fillStyle = k.accent; ctx.beginPath(); ctx.arc(W / 2 + q * W * z, y - 110 * u, 13 * u, 0, 7); ctx.fill(); }); ctx.fillStyle = k.ink; [0.2, 0.8].forEach((q) => { ctx.beginPath(); ctx.moveTo(x + w * q - 26 * u, y + h); ctx.lineTo(x + w * q + 26 * u, y + h); ctx.lineTo(x + w * q + (q < 0.5 ? -20 : 20) * u, y + h + 70 * u); ctx.fill(); });
    sheet(k, x, y, w, h, wood, { surface: "kraft", r: 60 * u }); const sx = x + 46 * u, sy = y + 46 * u, sw = w * 0.78, sh = h - 92 * u; ctx.save(); rr(ctx, sx, sy, sw, sh, 56 * u); ctx.clip(); if (k.img && !k.cut) photo(k, { x: sx, y: sy, w: sw, h: sh }, { mask: "rect" }); else { surface(k, "riso", k.main, sx, sy, sw, sh); burst(k, sx + sw / 2, sy + sh * 0.36, sw, 18, alpha(fg(k.main, k), 0.12)); if (k.img) photo(k, { x: sx + sw * 0.2, y: sy + 20 * u, w: sw * 0.6, h: sh * 0.5 }, {}); else draw(k, 0, sx + sw / 2, sy + sh * 0.28, sh * 0.42, { color: fg(k.main, k), second: contrast(k.accent, k.main) > 1.3 ? k.accent : null }); }
    const ty = sy + sh * 0.52; ctx.fillStyle = alpha(k.ink, 0.88); ctx.fillRect(sx, ty, sw, sh * 0.48); if (k.s.kicker) { const lb = [k.accent, k.paper].find((c) => contrast(c, k.ink) > 3) || "#FFF"; ctx.fillStyle = lb; ctx.fillRect(sx, ty, sw * 0.62, 58 * u); Lb(k, k.s.kicker, sx + 34 * u, ty + 13 * u, sw * 0.62 - 50 * u, { color: fg(lb, k), size: 26 }); } D(k, k.s.title, { x: sx + 34 * u, y: ty + (k.s.kicker ? 72 : 24) * u, w: sw - 68 * u, h: sh * 0.48 - (k.s.kicker ? 96 : 50) * u }, { bg: k.ink, color: k.paper, emBox: null, valign: "middle", size: 104 * u }); ctx.fillStyle = "rgba(0,0,0,.1)"; for (let a = sy; a < sy + sh; a += 9 * u) ctx.fillRect(sx, a, sw, 3 * u); const gl = ctx.createLinearGradient(sx, sy, sx + sw * 0.6, sy + sh * 0.5); gl.addColorStop(0, "rgba(255,255,255,.2)"); gl.addColorStop(0.5, "rgba(255,255,255,0)"); ctx.fillStyle = gl; ctx.fillRect(sx, sy, sw, sh); ctx.restore();
    const kx = x + w * 0.915; [0.2, 0.42].forEach((q, i) => { ctx.save(); ctx.translate(kx, y + h * q); ctx.rotate(clock() * (i ? 0 : 0.3)); ctx.fillStyle = k.paper; ctx.beginPath(); ctx.arc(0, 0, 46 * u, 0, 7); ctx.fill(); ctx.fillStyle = k.ink; ctx.fillRect(-5 * u, -44 * u, 10 * u, 44 * u); ctx.restore(); }); ctx.fillStyle = alpha("#000", 0.4); for (let i = 0; i < 6; i++) ctx.fillRect(kx - 46 * u, y + h * 0.6 + i * 26 * u, 92 * u, 10 * u); const by = y + h + (sq ? 76 : 96) * u; Tx(k, k.s.body, { x: m, y: by, w: W - 2 * m, h: H - 136 * u - by }, { bg: k.second, weight: 700, size: 40 * u }); foot(k, k.second);
  } };

  // ---------- forecast for the buyer's day
  F.forecast = { name: "Forecast", needs: "details", draw(k) {
    const { ctx, W, H, u, m } = k, d = rows(k, 4), B = k.main, f = fg(B, k); surface(k, "riso", B); ctx.save(); ctx.globalAlpha = 0.35; const g = ctx.createRadialGradient(W * 0.85, H * 0.08, 0, W * 0.85, H * 0.08, W * 0.8); g.addColorStop(0, k.accent); g.addColorStop(1, alpha(k.accent, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore(); draw(k, 0, W * 0.79, H * 0.2, W * 0.3, { color: contrast(k.accent, B) > 1.4 ? k.accent : f, second: alpha(k.ink, 0.5) }); Lb(k, k.s.kicker || k.w.name, m, 84 * u, W * 0.56, { color: f }); const t = D(k, k.s.title, { x: m, y: 140 * u, w: W * 0.58, h: H * 0.36 }, { bg: B, size: 110 * u }); Tx(k, has(k) ? k.s.body : "", { x: m, y: t.bottom + 20 * u, w: W * 0.6, h: Math.max(44 * u, H * 0.54 - t.bottom - 20 * u) }, { bg: B, size: 34 * u });
    const y = H * 0.56, h = H * 0.3, n = Math.max(1, d.length), w = W - 2 * m, cw = w / n; sheet(k, m, y, w, h, mix(k.paper, "#FFF", 0.3), { r: 34 * u, inside: () => d.forEach(([a, b], i) => { const cx = m + i * cw; if (i) { ctx.fillStyle = alpha(k.ink, 0.12); ctx.fillRect(cx, y + 30 * u, 3 * u, h - 60 * u); } item(k, cx + cw / 2, y + h / 2, () => { fit(ctx, a, { x: cx + 12 * u, y: y + 22 * u, w: cw - 24 * u, h: h * 0.2, family: k.T.body, weight: 700, size: 33 * u, min: 18 * u, lh: 1.1, color: fg(k.paper, k), align: "center", valign: "middle" }); draw(k, i + 1, cx + cw / 2, y + h * 0.46, Math.min(cw * 0.5, h * 0.34), { color: contrast(k.main, k.paper) > 1.8 ? k.main : k.ink }); fit(ctx, b || "", { x: cx + 12 * u, y: y + h * 0.66, w: cw - 24 * u, h: h * 0.3, family: k.T.body, weight: 400, size: 33 * u, min: 18 * u, lh: 1.14, color: fg(k.paper, k), align: "center", valign: "middle" }); }); }) }); foot(k, B);
  } };

  // ================================================================== THE BRAND'S OWN LOOK
  // Set the way its in-house designer would: its colours, its typeface, its logo, its corners, its amount of space. No borrowed objects.
  const rad = (k, z) => (k.w.radius >= 999 ? z / 2 : Math.min(z / 2, (k.w.radius ?? 14) * k.u * 1.6));
  const airy = (k) => k.w.layout === "airy", loud = (k) => k.w.layout === "bold";
  function device(k, cx, cy, size, color, a = 0.09) { // the logo's own shape, big and cropped: the brand's graphic signature
    const { ctx } = k; ctx.save(); ctx.globalAlpha *= a;
    if (k.logo) { const L = logoOn(k, "#000000", color), c = logoClean(k.logo), s = size / Math.max(c.width, c.height); const m = document.createElement("canvas"); m.width = c.width; m.height = c.height; const g = m.getContext("2d"); g.drawImage(c, 0, 0); g.globalCompositeOperation = "source-in"; g.fillStyle = color; g.fillRect(0, 0, m.width, m.height); ctx.drawImage(m, cx - c.width * s / 2, cy - c.height * s / 2, c.width * s, c.height * s); }
    else { ctx.font = `${k.T.hw} ${size}px ${k.T.head}${NOTO}`; ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText((k.brand || "B").trim()[0].toUpperCase(), cx, cy); ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; }
    ctx.restore();
  }
  function onScreen(k, b) { // an app or software: the client's screenshot, on the device it lives on
    const { ctx, u } = k, img = k.img, phone = k.w.screen === "phone", dark = "#0E0E10";
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 50 * u; ctx.shadowOffsetY = 24 * u;
    if (phone) {
      const h = Math.min(b.h, b.w * 2.05), w = h / 2.05, x = b.x + (b.w - w) / 2, y = b.y + (b.h - h) / 2, r = w * 0.16, bz = w * 0.045;
      rr(ctx, x, y, w, h, r); ctx.fillStyle = dark; ctx.fill(); ctx.shadowColor = "transparent";
      ctx.save(); rr(ctx, x + bz, y + bz, w - 2 * bz, h - 2 * bz, r - bz); ctx.clip(); cover(ctx, img, x + bz, y + bz, w - 2 * bz, h - 2 * bz, { y: 0 }); ctx.restore();
      rr(ctx, x + w / 2 - w * 0.15, y + bz + w * 0.03, w * 0.3, w * 0.075, w * 0.04); ctx.fillStyle = dark; ctx.fill();
    } else {
      const w = Math.min(b.w, b.h * 1.5), sh = w * 0.62, x = b.x + (b.w - w) / 2, y = b.y + (b.h - sh * 1.08) / 2, bz = w * 0.025;
      rr(ctx, x + w * 0.06, y, w * 0.88, sh, w * 0.03); ctx.fillStyle = dark; ctx.fill(); ctx.shadowColor = "transparent";
      ctx.save(); ctx.beginPath(); ctx.rect(x + w * 0.06 + bz, y + bz, w * 0.88 - 2 * bz, sh - 2 * bz); ctx.clip(); cover(ctx, img, x + w * 0.06 + bz, y + bz, w * 0.88 - 2 * bz, sh - 2 * bz, { y: 0 }); ctx.restore();
      rr(ctx, x, y + sh, w, sh * 0.06, sh * 0.03); ctx.fillStyle = "#C9CBD1"; ctx.fill();
    }
    ctx.restore(); return true;
  }
  function hshot(k, b, round) { // the product as the brand photographs it
    const { ctx, u } = k; if (!k.img) return false;
    if (k.w.screen && !k.cut) return onScreen(k, b);
    if (k.cut) { ctx.save(); ctx.fillStyle = "rgba(0,0,0,.16)"; ctx.beginPath(); ctx.ellipse(b.x + b.w / 2, b.y + b.h * 0.96, b.w * 0.32, 22 * u, 0, 0, 7); ctx.filter = `blur(${14 * u}px)`; ctx.fill(); ctx.restore(); contain(ctx, k.img, b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, true, (k.s.focus || {}).zoom); return true; }
    ctx.save(); rr(ctx, b.x, b.y, b.w, b.h, round ?? rad(k, Math.min(b.w, b.h) * 0.2)); ctx.clip(); const f = k.s.focus || {}; cover(ctx, k.img, b.x, b.y, b.w, b.h, f); ctx.restore(); return true;
  }
  function hfoot(k, base, o = {}) { const { W, H, u } = k, m = o.m || k.m, f = fg(base, k); k.under = base; if (o.rule !== false) { ctx0(k).fillStyle = alpha(f, 0.16); ctx0(k).fillRect(m, H - 170 * u, W - 2 * m, 2 * u); } brand(k, m, H - 128 * u, (airy(k) ? 46 : 56) * u, f); if (k.s.cta) cta(k, k.s.cta, W - m, H - 136 * u, o.ctaBg || (contrast(k.accent, base) > 1.8 ? k.accent : f), "right"); }
  const ctx0 = (k) => k.ctx;

  F.hero = { name: "Product hero", draw(k) {
    const { ctx, W, H, u } = k, v = k.v % 2, base = v ? k.paper : k.main, f = fg(base, k), m = (airy(k) ? 96 : 76) * u; k.under = base;
    surface(k, "clean", base); device(k, W * 0.9, H * 0.78, W * 1.15, f, airy(k) ? 0.05 : 0.08);
    Lb(k, k.s.kicker, m, 96 * u, W * 0.6, { bg: base, color: contrast(k.accent, base) > 2.6 ? k.accent : f });
    if (!k.img) { // no product picture: a clean type layout, never a stock icon - the words and the brand's own mark carry it
      const hi = contrast(k.accent, base) > 2.2 ? k.accent : em(base, k);
      const t = D(k, k.s.title, { x: m, y: H * 0.2, w: W - 2 * m, h: H * 0.42, valign: "middle" }, { bg: base, size: (airy(k) ? 120 : loud(k) ? 160 : 140) * u, emBox: null, em: hi });
      ctx.fillStyle = hi; ctx.fillRect(m, t.bottom + 40 * u, 96 * u, 6 * u);
      Tx(k, k.s.body, { x: m, y: t.bottom + 76 * u, w: W * 0.74, h: H - 250 * u - t.bottom - 76 * u }, { bg: base, size: 36 * u, weight: 500, color: alpha(f, 0.82) }); hfoot(k, base, { m });
      return;
    }
    const t = D(k, k.s.title, { x: m, y: 150 * u, w: W - 2 * m, h: H * 0.27 }, { bg: base, size: (airy(k) ? 104 : loud(k) ? 150 : 128) * u, emBox: null, em: contrast(k.accent, base) > 2.2 ? k.accent : em(base, k) });
    const top = t.bottom + 40 * u, b = { x: m, y: top, w: W - 2 * m, h: H - 230 * u - top - (k.s.body ? 70 * u : 0) };
    hshot(k, b);
    Tx(k, k.s.body, { x: m, y: H - 236 * u, w: W - 2 * m, h: 60 * u }, { bg: base, size: 32 * u, weight: 500, maxLines: 2 }); hfoot(k, base, { m });
  } };

  F.split = { name: "Split", draw(k) {
    const { ctx, W, H, u } = k, v = k.v % 2, panel = v ? k.paper : k.main, f = fg(panel, k), tall = H / W > 1.4, m = 64 * u; k.under = panel; surface(k, "clean", panel);
    const pw = k.img ? 0.5 : 0.4;  // without a photo the panel only holds the brand's mark, so the words get more room
    const pb = tall ? { x: 0, y: 0, w: W, h: H * 0.46 } : { x: v ? W * (1 - pw) : 0, y: 0, w: W * pw, h: H };
    if (k.img && !k.cut && !k.w.screen) { ctx.save(); ctx.beginPath(); ctx.rect(pb.x, pb.y, pb.w, pb.h); ctx.clip(); const fo = k.s.focus || {}; cover(ctx, k.img, pb.x, pb.y, pb.w, pb.h, fo); ctx.restore(); }
    else { const c = v ? k.main : mix(k.main, "#000000", 0.18); ctx.fillStyle = c; ctx.fillRect(pb.x, pb.y, pb.w, pb.h); k.under = c; if (k.img) hshot(k, { x: pb.x + pb.w * 0.1, y: pb.y + pb.h * 0.14, w: pb.w * 0.8, h: pb.h * 0.72 }); else { device(k, pb.x + pb.w / 2, pb.y + pb.h / 2, Math.min(pb.w, pb.h) * 0.62, fg(c, k), 0.9); } k.under = panel; }
    const tx = tall ? { x: m, y: pb.h + 64 * u, w: W - 2 * m } : { x: (v ? 0 : W * pw) + m, y: 120 * u, w: W * (1 - pw) - 2 * m };
    Lb(k, k.s.kicker, tx.x, tx.y, tx.w, { bg: panel, color: contrast(k.accent, panel) > 2.4 ? k.accent : f }); ctx.fillStyle = contrast(k.accent, panel) > 1.6 ? k.accent : f; ctx.fillRect(tx.x, tx.y + 50 * u, 70 * u, 6 * u);
    const t = D(k, k.s.title, { x: tx.x, y: tx.y + 84 * u, w: tx.w, h: (tall ? H * 0.24 : H * 0.44) }, { bg: panel, size: (tall ? 112 : 96) * u, emBox: null });
    Tx(k, k.s.body, { x: tx.x, y: t.bottom + 28 * u, w: tx.w, h: (tall ? H - 220 * u : H - 270 * u) - t.bottom - 28 * u }, { bg: panel, size: 33 * u });
    const fy = H - 128 * u, narrow = tx.w < 520 * u; brand(k, tx.x, fy, 52 * u, f);
    if (k.s.cta) narrow ? cta(k, k.s.cta, tx.x, fy - 96 * u, contrast(k.accent, panel) > 1.8 ? k.accent : f, "left")  // a narrow column: the button sits above the name
      : cta(k, k.s.cta, tx.x + tx.w, fy - 8 * u, contrast(k.accent, panel) > 1.8 ? k.accent : f, "right");
  } };

  F.statement = { name: "Statement", draw(k) {
    const { ctx, W, H, u } = k, v = k.v % 3, base = [k.paper, k.main, k.ink][v], f = fg(base, k), m = (airy(k) ? 110 : 84) * u; k.under = base; surface(k, "clean", base);
    if (!airy(k)) device(k, W - 40 * u, 60 * u, W * 0.5, f, 0.06);
    brand(k, m, 88 * u, 52 * u, f); Lb(k, k.s.kicker, m, 210 * u, W - 2 * m, { bg: base, color: contrast(k.accent, base) > 2.4 ? k.accent : alpha(f, 0.7) });
    const hi = contrast(k.accent, base) > 2.2 ? k.accent : contrast(k.main, base) > 2.2 ? k.main : f;
    const t = D(k, k.s.title, { x: m, y: 270 * u, w: W - 2 * m, h: H * 0.5, valign: "middle" }, { bg: base, color: f, em: hi, emBox: null, size: (airy(k) ? 120 : 170) * u });
    ctx.fillStyle = hi; ctx.fillRect(m, t.bottom + 34 * u, 120 * u, 8 * u);
    Tx(k, k.s.body, { x: m, y: t.bottom + 70 * u, w: W * 0.72, h: H - 210 * u - t.bottom - 70 * u }, { bg: base, size: 34 * u, color: alpha(f, 0.82) });
    if (k.s.cta) cta(k, k.s.cta, m, H - 150 * u, contrast(k.accent, base) > 1.8 ? k.accent : f, "left"); ctx.font = `600 ${26 * u}px ${k.T.body}`; ctx.fillStyle = alpha(f, 0.6); ctx.textAlign = "right"; ctx.fillText(k.handle || "", W - m, H - 100 * u); ctx.textAlign = "left";
  } };

  F.frame = { name: "Framed photo", needs: "photo", draw(k) {
    const { ctx, W, H, u } = k; if (!k.img) return F.hero.draw(k); const base = k.main, f = fg(base, k), p = 48 * u; k.under = base; surface(k, "clean", base);
    const b = { x: p, y: p, w: W - 2 * p, h: H * 0.7 }; hshot(k, b, rad(k, W * 0.12)); if (k.cut) { ctx.save(); ctx.globalCompositeOperation = "destination-over"; ctx.fillStyle = k.paper; rr(ctx, b.x, b.y, b.w, b.h, rad(k, W * 0.12)); ctx.fill(); ctx.restore(); }
    const by = b.y + b.h - 90 * u, bw = W - 2 * p - 80 * u, bx = p + 40 * u, P = k.paper, ms = D(k, k.s.title, { x: 0, y: 0, w: bw - 100 * u, h: H * 0.2 }, { draw: false, size: 92 * u, bg: P }), bh = ms.height + (k.s.kicker ? 120 : 84) * u;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.18)"; ctx.shadowBlur = 30 * u; ctx.shadowOffsetY = 10 * u; ctx.fillStyle = P; rr(ctx, bx, by, bw, bh, rad(k, 60 * u)); ctx.fill(); ctx.restore(); k.under = P;
    Lb(k, k.s.kicker, bx + 50 * u, by + 34 * u, bw - 100 * u, { bg: P, color: contrast(k.main, P) > 2.4 ? k.main : fg(P, k) }); D(k, k.s.title, { x: bx + 50 * u, y: by + (k.s.kicker ? 78 : 42) * u, w: bw - 100 * u, h: H * 0.2 }, { size: 92 * u, bg: P, emBox: null }); k.under = base;
    const fy = Math.max(by + bh + 40 * u, H - 130 * u); Tx(k, k.s.body, { x: p + 10 * u, y: fy - 4 * u, w: W * 0.5, h: H - fy - 30 * u }, { bg: base, size: 30 * u, weight: 500 }); brand(k, W - p - 10 * u, fy + 4 * u, 50 * u, f, "right");
  } };

  F.bold = { name: "Colour block", draw(k) {
    const { ctx, W, H, u } = k, v = k.v % 2, base = v ? k.accent : k.main, f = fg(base, k), m = 76 * u; k.under = base; surface(k, "clean", base);
    const words = bare(k.s.title).split(/\s+/), star = (String(k.s.title).match(/\*([^*]+)\*/) || [])[1], big = (star && star.split(/\s+/).length <= 2 ? star : words.reduce((a, b) => (b.length > a.length ? b : a), "")).replace(/[^\p{L}\p{N}₹% ]/gu, "").trim();
    device(k, W * 0.18, H * 0.86, W * 0.9, f, 0.07); brand(k, m, 84 * u, 54 * u, f); Lb(k, k.s.kicker, W * 0.4, 96 * u, W * 0.6 - m, { bg: base, align: "right", color: alpha(f, 0.75) });
    const z = fit(k.ctx, (k.T.caps ? big.toUpperCase() : big), { x: m - 6 * u, y: H * 0.2, w: W - 2 * m + 12 * u, h: H * 0.34, family: k.T.head, weight: k.T.hw, size: 400 * u, min: 90 * u, lh: 0.92, color: f, maxLines: 1, valign: "middle" });
    D(k, k.s.title, { x: m, y: z.bottom + 36 * u, w: W * 0.8, h: H * 0.2 }, { bg: base, size: 78 * u, emBox: null, em: contrast(k.paper, base) > 3 && f !== k.paper ? k.paper : f });
    Tx(k, k.s.body, { x: m, y: H - 290 * u, w: W * 0.7, h: 100 * u }, { bg: base, size: 32 * u, color: alpha(f, 0.85) }); hfoot(k, base, { m, ctaBg: contrast(k.paper, base) > 2 ? k.paper : k.ink });
  } };


  // ================================================================== THE DESIGNER
  /* A campaign designed from the client's own words about the look. The art director writes a design language for the brand
     (typefaces, colours, ground, graphic system, photo treatment, details) and these compositions set the words in it, the way a
     senior designer builds a campaign system: one grammar, many layouts. Nothing here is a themed object. */
  const DL = (k) => k.w.dl || {};
  const darkC = (c) => lum(c) < 0.4;
  const groundOf = (k, step = 0) => { const p = { paper: k.paper, main: k.main, ink: k.ink, second: k.second, accent: k.accent }, l = (DL(k).grounds || ["paper"]).map((x) => p[x] || k.paper); return l[(k.v + step) % l.length]; };
  const hiOn = (k, base) => [k.accent, k.main, k.second, k.ink].find((c) => contrast(c, base) > 2.4) || fg(base, k);
  const sz = (k, huge, big, fine) => ({ huge: huge * 1.2, big: big * 1.18, refined: fine * 1.1 }[DL(k).scale] || big * 1.18) * k.u;
  const bareT = (s) => String(s || "").replace(/\*/g, "");
  const markWord = (k) => { const t = String(k.s.title || ""), star = (t.match(/\*([^*]+)\*/) || [])[1], w = bareT(t).split(/\s+/); return (star && star.split(/\s+/).length <= 2 ? star : w.reduce((a, b) => (b.replace(/\W/g, "").length > a.replace(/\W/g, "").length ? b : a), "")).replace(/[^\p{L}\p{N}₹%' ]/gu, "").trim(); };
  const LABEL = { product: "The product", meme: "Overheard", tips: "Good to know", offer: "This week", bts: "Behind it", festive: "This season", trend: "Trending now" };

  function ground(k, base) {
    const { ctx, W, H, u } = k, d = DL(k), r = rng(`${k.w.name}${k.s.type}`), hi = hiOn(k, base);
    ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
    if (d.bg === "gradient") { const g = ctx.createLinearGradient(0, 0, W * 0.35, H); g.addColorStop(0, mix(base, darkC(base) ? "#FFFFFF" : "#FFFFFF", darkC(base) ? 0.07 : 0.45)); g.addColorStop(1, mix(base, hi, darkC(base) ? 0.28 : 0.2)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    if (d.bg === "glow") { const x = W * (r() < 0.5 ? 0.86 : 0.14), y = H * (0.08 + r() * 0.16), g = ctx.createRadialGradient(x, y, 0, x, y, W * 1.05); g.addColorStop(0, alpha(hi, darkC(base) ? 0.6 : 0.42)); g.addColorStop(0.55, alpha(hi, darkC(base) ? 0.12 : 0.08)); g.addColorStop(1, alpha(hi, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    if (d.bg === "mesh") [[hi, 0.18, 0.12, 0.8], [k.second, 0.92, 0.42, 0.75], [k.main, 0.28, 0.95, 0.9]].forEach(([c, x, y, s]) => { if (contrast(c, base) < 1.08) return; const g = ctx.createRadialGradient(W * x, H * y, 0, W * x, H * y, W * s); g.addColorStop(0, alpha(c, 0.6)); g.addColorStop(1, alpha(c, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); });
    if (d.texture === "paper") over(k, "fibre", fibres, darkC(base) ? "screen" : "multiply", 0.5, 0, 0, W, H);
    if (d.texture === "halftone") { const s = 22 * u, f = alpha(fg(base, k), 0.13); ctx.fillStyle = f; for (let y = H * 0.55; y < H + s; y += s) for (let x = W * 0.35; x < W + s; x += s) { const t = clamp(((x - W * 0.35) / (W * 0.65)) * 0.5 + ((y - H * 0.55) / (H * 0.45)) * 0.5, 0, 1); if (t < 0.08) continue; ctx.beginPath(); ctx.arc(x + ((y / s) % 2) * s * 0.5, y, s * 0.42 * t, 0, 7); ctx.fill(); } }
  }
  function grainUp(k) { if (DL(k).texture === "grain") finish(k, 0.16); }
  function blobPath(ctx, cx, cy, rad, r, n = 7) { const p = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, q = rad * (0.78 + r() * 0.36); p.push([cx + Math.cos(a) * q, cy + Math.sin(a) * q]); } ctx.beginPath(); for (let i = 0; i <= n; i++) { const a = p[i % n], b = p[(i + 1) % n], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; i ? ctx.quadraticCurveTo(a[0], a[1], mx, my) : ctx.moveTo(mx, my); } ctx.closePath(); }
  function star4(ctx, x, y, s) { ctx.beginPath(); ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x, y, x + s, y); ctx.quadraticCurveTo(x, y, x, y + s); ctx.quadraticCurveTo(x, y, x - s, y); ctx.quadraticCurveTo(x, y, x, y - s); ctx.fill(); }
  /* the campaign's graphic system, drawn into a zone; soft = quietly behind words */
  function gfx(k, base, b, o = {}) {
    const { ctx, W, H, u } = k, d = DL(k), g = o.kind || d.graphic || "none", f = fg(base, k), hi = hiOn(k, base), r = rng(`${k.w.name}${k.s.type}${g}`), soft = !!o.soft, A1 = soft ? 0.14 : 1, line = alpha(f, soft ? 0.12 : 0.28), cx = b.x + b.w / 2, cy = b.y + b.h / 2, R0 = Math.min(b.w, b.h) / 2;
    if (g === "none") return;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    if (g === "circle") { ctx.fillStyle = alpha(hi, A1); ctx.beginPath(); ctx.arc(cx, cy, R0, 0, 7); ctx.fill(); if (!soft) { ctx.strokeStyle = alpha(f, 0.3); ctx.lineWidth = 2 * u; ctx.beginPath(); ctx.arc(cx + R0 * 0.18, cy - R0 * 0.12, R0 * 1.08, 0, 7); ctx.stroke(); } }
    else if (g === "arcs") { const n = 4; for (let i = 0; i < n; i++) { ctx.fillStyle = alpha([hi, k.second, f, k.main][i % 4] === base ? k.accent : [hi, k.second, f, k.main][i % 4], soft ? 0.1 : 0.95); ctx.beginPath(); const rr0 = R0 * 2 * (1 - i / n); ctx.moveTo(b.x + b.w, b.y + b.h); ctx.arc(b.x + b.w, b.y + b.h, rr0, Math.PI, Math.PI * 1.5); ctx.closePath(); ctx.fill(); } }
    else if (g === "blob") { ctx.fillStyle = alpha(hi, A1); blobPath(ctx, cx, cy, R0, r); ctx.fill(); ctx.fillStyle = alpha(k.second === base ? k.main : k.second, soft ? 0.08 : 0.7); blobPath(ctx, cx + R0 * 0.55, cy + R0 * 0.5, R0 * 0.38, r, 6); ctx.fill(); }
    else if (g === "stripes") { ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip(); ctx.fillStyle = alpha(hi, soft ? 0.12 : 0.9); const s = 34 * u; ctx.translate(cx, cy); ctx.rotate(-0.5); for (let x = -b.w * 1.2; x < b.w * 1.2; x += s * 2) ctx.fillRect(x, -b.h * 1.4, s, b.h * 2.8); }
    else if (g === "sparkle") { ctx.fillStyle = alpha(hi, soft ? 0.3 : 1); star4(ctx, cx, cy, R0 * 0.55); ctx.fillStyle = alpha(f, soft ? 0.2 : 0.85); star4(ctx, cx + R0 * 0.62, cy - R0 * 0.55, R0 * 0.2); star4(ctx, cx - R0 * 0.6, cy + R0 * 0.62, R0 * 0.13); }
    else if (g === "orbit") { ctx.strokeStyle = line; ctx.lineWidth = 2 * u; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(cx, cy, R0 * (1 - i * 0.18), R0 * (0.38 + i * 0.1), -0.4 + i * 0.5, 0, 7); ctx.stroke(); } ctx.fillStyle = hi; [[0.9, 0.2], [-0.5, 0.33], [0.2, -0.36]].forEach(([a, bb]) => { ctx.beginPath(); ctx.arc(cx + R0 * a * 0.9, cy + R0 * bb, 9 * u, 0, 7); ctx.fill(); }); }
    else if (g === "dots") { const s = 26 * u; ctx.fillStyle = alpha(soft ? f : hi, soft ? 0.14 : 0.9); for (let y = b.y; y <= b.y + b.h; y += s) for (let x = b.x; x <= b.x + b.w; x += s) { ctx.beginPath(); ctx.arc(x, y, 4.5 * u, 0, 7); ctx.fill(); } }
    else if (g === "checker") { const s = Math.max(30 * u, b.w / 8); for (let y = b.y, j = 0; y < b.y + b.h; y += s, j++) for (let x = b.x, i = 0; x < b.x + b.w; x += s, i++) if ((i + j) % 2) { ctx.fillStyle = alpha(hi, soft ? 0.1 : 0.95); ctx.fillRect(x, y, s, s); } }
    else if (g === "bars") { const n = 9, bw = b.w / (n * 1.6); for (let i = 0; i < n; i++) { const h = b.h * (0.25 + 0.75 * Math.abs(Math.sin(i * 1.7 + r() * 0.6))); ctx.fillStyle = alpha(i === n - 3 ? hi : f, soft ? 0.12 : i === n - 3 ? 1 : 0.22); rr(ctx, b.x + i * bw * 1.6, b.y + b.h - h, bw, h, bw / 2); ctx.fill(); } }
    else if (g === "wave") { ctx.strokeStyle = alpha(hi, soft ? 0.18 : 0.9); ctx.lineWidth = 4 * u; for (let j = 0; j < 6; j++) { ctx.beginPath(); for (let x = b.x; x <= b.x + b.w; x += 8 * u) { const y = b.y + b.h * (0.15 + j * 0.14) + Math.sin((x / b.w) * Math.PI * 2.4 + j * 0.5) * 22 * u; x === b.x ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); } }
    else if (g === "numeral") { ctx.font = `${k.T.hw} ${b.h}px ${k.T.head}`; ctx.lineWidth = 2.5 * u; ctx.strokeStyle = alpha(hi, soft ? 0.2 : 0.75); ctx.textBaseline = "middle"; ctx.textAlign = "center"; ctx.strokeText(String(((k.s.type && Object.keys(LABEL).indexOf(k.s.type)) || 0) + 1).padStart(2, "0"), cx, cy); }
    else if (g === "sticker") { const t = ` ${k.brand} · ${DL(k).line || LABEL[k.s.type] || ""} ·`.toUpperCase(), rad = R0 * 0.9; ctx.translate(cx, cy); ctx.rotate(-0.25); ctx.fillStyle = alpha(hi, soft ? 0.15 : 1); ctx.beginPath(); ctx.arc(0, 0, rad, 0, 7); ctx.fill(); if (!soft) { const c2 = fg(hi, k); ctx.fillStyle = c2; ctx.font = `700 ${rad * 0.15}px ${k.T.body}`; ctx.textAlign = "center"; const n = t.length; for (let i = 0; i < n; i++) { ctx.save(); ctx.rotate((i / n) * Math.PI * 2); ctx.fillText(t[i], 0, -rad * 0.74); ctx.restore(); } star4(ctx, 0, 0, rad * 0.32); } }
    else if (g === "grid") { ctx.strokeStyle = alpha(f, 0.08); ctx.lineWidth = 1.5 * u; const s = W / 8; for (let x = s; x < W; x += s) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); } for (let y = s; y < H; y += s) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); } ctx.strokeStyle = alpha(hi, 0.8); ctx.lineWidth = 2.5 * u; [[s * 6, s * 2], [s * 2, s * 8]].forEach(([x, y]) => { if (y > H) return; ctx.beginPath(); ctx.moveTo(x - 16 * u, y); ctx.lineTo(x + 16 * u, y); ctx.moveTo(x, y - 16 * u); ctx.lineTo(x, y + 16 * u); ctx.stroke(); }); }
    else if (g === "rules" || g === "frame") { ctx.strokeStyle = alpha(f, 0.3); ctx.lineWidth = 2 * u; if (g === "frame") { const p = 34 * u; ctx.strokeRect(p, p, W - 2 * p, H - 2 * p); } else { ctx.beginPath(); ctx.moveTo(k.m, 150 * u); ctx.lineTo(W - k.m, 150 * u); ctx.moveTo(k.m, H - 150 * u); ctx.lineTo(W - k.m, H - 150 * u); ctx.stroke(); } }
    ctx.restore();
  }
  /* small print in the corners: what a designer adds so a page feels set, not filled */
  function micro(k, base, top = true) {
    if (!DL(k).corners) return; const { ctx, W, H, u, m } = k, c = alpha(fg(base, k), 0.62); ctx.save(); ctx.font = `500 ${22 * u}px ${k.T.body}`; ctx.fillStyle = c; ctx.letterSpacing = `${2.5 * u}px`;
    if (top) { ctx.textAlign = "right"; ctx.fillText((LABEL[k.s.type] || "").toUpperCase(), W - m, 92 * u); }
    else { ctx.textAlign = "right"; ctx.fillText((k.handle || "").toUpperCase(), W - m, H - 66 * u); }
    ctx.restore();
  }
  /* what sits above the headline: the trend it rides (when the client picked one) or the kicker */
  function kick(k, base, x, y, w, align) {
    const { ctx, u } = k, f = fg(base, k);
    if (k.s.trend) { const t = `${k.s.trend}`.toUpperCase(); ctx.save(); ctx.font = `700 ${23 * u}px ${k.T.body}`; ctx.letterSpacing = `${2 * u}px`; const tw = Math.min(w, ctx.measureText(t).width + 86 * u), h = 50 * u, bx = align === "center" ? x + (w - tw) / 2 : x;
      ctx.fillStyle = hiOn(k, base); rr(ctx, bx, y, tw, h, h / 2); ctx.fill(); const c2 = fg(ctx.fillStyle, k); ctx.fillStyle = c2; ctx.beginPath(); ctx.arc(bx + 28 * u, y + h / 2, 7 * u, 0, 7); ctx.fill(); ctx.textAlign = "left"; ctx.fillText(t, bx + 48 * u, y + h * 0.66, tw - 66 * u); ctx.restore(); return h + 14 * u; }
    return k.s.kicker ? Lb(k, k.s.kicker, x, y, w, { bg: base, align, color: contrast(k.accent, base) > 2.6 ? k.accent : alpha(f, 0.75) }) + 14 * u : 0;
  }
  function head(k, base, b, o = {}) { // the headline in the campaign's type: key words in the accent face and the chosen mark
    const d = DL(k), hi = hiOn(k, base), a = d.accent, mark = ["underline", "circle", "outline", "swash"].includes(d.em) ? d.em : null;
    const em = d.em === "marker" ? fg(hi, k) : mark && mark !== "outline" ? fg(base, k) : d.em === "italic" && !a ? fg(base, k) : hi;
    return D(k, k.s.title, b, { bg: base, emBox: d.em === "marker" ? hi : null, em, emItalic: d.em === "italic" || !!(a && a.italic), emFamily: a ? `'${a.family}'` : null, emWeight: a && a.weight,
      emDeco: mark, emDecoColor: hi, align: d.align === "center" ? "center" : "left", ...o });
  }
  function shapePath(ctx, k, b, shape) { const u = k.u; if (shape === "circle") { ctx.beginPath(); ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, Math.min(b.w, b.h) / 2, Math.min(b.w, b.h) / 2, 0, 0, 7); } else if (shape === "arch") { const r = b.w / 2; ctx.beginPath(); ctx.moveTo(b.x, b.y + b.h); ctx.lineTo(b.x, b.y + r); ctx.arc(b.x + r, b.y + r, r, Math.PI, 0); ctx.lineTo(b.x + b.w, b.y + b.h); ctx.closePath(); } else rr(ctx, b.x, b.y, b.w, b.h, shape === "rounded" ? 44 * u : Math.min(b.w, b.h) / 2 * Math.min(1, (DL(k).radius || 0) / 60)); }
  /* the product: a screenshot on its device, a cut-out standing on the page, or a photo in the campaign's shape and treatment */
  function pic(k, b, shape) {
    const { ctx, u } = k, d = DL(k); if (!k.img) return false;
    if (k.w.screen && !k.cut) return onScreen(k, b);
    if (k.cut) { ctx.save(); ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.filter = `blur(${16 * u}px)`; ctx.beginPath(); ctx.ellipse(b.x + b.w / 2, b.y + b.h * 0.97, b.w * 0.3, 20 * u, 0, 0, 7); ctx.fill(); ctx.restore(); contain(ctx, k.img, b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, true, (k.s.focus || {}).zoom); return true; }
    if (shape === "circle") { const s = Math.min(b.w, b.h); b = { x: b.x + (b.w - s) / 2, y: b.y + (b.h - s) / 2, w: s, h: s }; }
    ctx.save(); shapePath(ctx, k, b, shape || d.photo); ctx.clip(); if (d.treat === "mono" || d.treat === "duotone") ctx.filter = "grayscale(1) contrast(1.12)"; else if (d.treat === "warm") ctx.filter = "saturate(1.08) sepia(.14)"; cover(ctx, k.img, b.x, b.y, b.w, b.h, k.s.focus || {}); ctx.filter = "none";
    if (d.treat === "duotone") { ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = mix(k.main, "#FFFFFF", 0.2); ctx.fillRect(b.x, b.y, b.w, b.h); ctx.globalCompositeOperation = "screen"; ctx.fillStyle = alpha(k.accent, 0.18); ctx.fillRect(b.x, b.y, b.w, b.h); }
    ctx.restore(); return true;
  }
  function markOn(k, cx, cy, size, bg) { // the brand's own mark, big, when there is no picture
    const { ctx } = k; if (k.logo) { const L = logoOn(k, bg, fg(bg, k)); contain(ctx, L, cx, cy, size, size * 0.8); return; }
    const n = String(k.brand || "").trim(); fit(ctx, k.T.caps ? n.toUpperCase() : n, { x: cx - size, y: cy - size * 0.4, w: size * 2, h: size * 0.8, family: k.T.head, weight: k.T.hw, size: size * 0.7, min: 30 * k.u, lh: 1, color: fg(bg, k), align: "center", valign: "middle", maxLines: 1, track: -0.02 }); // the name set as a wordmark
  }
  function foot(k, base, o = {}) { // the logo sits at the top of most layouts; the foot carries the button and the handle
    const { ctx, W, H, u, m } = k, f = fg(base, k), y = H - (o.y || 118) * u; k.under = base;
    if (o.brand) brand(k, m, y, 48 * u, f);
    else if (k.handle) { ctx.save(); ctx.font = `500 ${23 * u}px ${k.T.body}`; ctx.letterSpacing = `${1.5 * u}px`; ctx.fillStyle = alpha(f, 0.6); ctx.fillText(k.handle, m, y + 34 * u); ctx.restore(); }
    if (k.s.cta && o.cta !== false) cta(k, k.s.cta, W - m, y - 10 * u, hiOn(k, base), "right");
  }
  const D_ = (name, draw) => (F[name] = { name, draw(k) { k.w.house = false; draw(k); grainUp(k); } });

  D_("dz_poster", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k), f = fg(base, k), c = DL(k).align === "center"; ground(k, base);
    gfx(k, base, c ? { x: W * 0.15, y: H * 0.2, w: W * 0.7, h: W * 0.7 } : { x: W * 0.52, y: H * 0.5, w: W * 0.8, h: W * 0.8 }, { soft: true });
    brand(k, c ? W / 2 : m, 70 * u, 44 * u, f, c ? "center" : "left"); micro(k, base);
    const ky = H * 0.2, kh = kick(k, base, m, ky, W - 2 * m, c ? "center" : "left");
    const t = head(k, base, { x: m, y: ky + kh + 10 * u, w: W - 2 * m, h: H * 0.44, valign: "middle" }, { size: sz(k, 190, 150, 112) });
    const hi = hiOn(k, base); ctx.fillStyle = hi; ctx.fillRect(c ? W / 2 - 50 * u : m, t.bottom + 40 * u, 100 * u, 6 * u);
    Tx(k, k.s.body, { x: c ? W * 0.13 : m, y: t.bottom + 76 * u, w: c ? W * 0.74 : W * 0.76, h: H - 200 * u - t.bottom - 76 * u }, { bg: base, size: 35 * u, color: alpha(f, 0.82), align: c ? "center" : "left" });
    if (k.s.cta) cta(k, k.s.cta, c ? W / 2 : m, H - 150 * u, hi, c ? "center" : "left"); else micro(k, base, false);
  });

  D_("dz_swiss", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k), f = fg(base, k), hi = hiOn(k, base); ground(k, base);
    ctx.fillStyle = alpha(f, 0.85); ctx.fillRect(m, 140 * u, W - 2 * m, 3 * u); ctx.fillRect(W / 2, H * 0.64, 2 * u, H * 0.36 - 150 * u);
    brand(k, m, 68 * u, 42 * u, f); ctx.save(); ctx.font = `${k.T.hw} ${64 * u}px ${k.T.head}`; ctx.fillStyle = hi; ctx.textAlign = "right"; ctx.fillText(String(Object.keys(LABEL).indexOf(k.s.type) + 1).padStart(2, "0"), W - m, 118 * u); ctx.restore();
    const kh = kick(k, base, m, 172 * u, W - 2 * m);
    head(k, base, { x: m - 4 * u, y: 172 * u + kh, w: W - 2 * m, h: H * 0.64 - 210 * u - kh }, { size: sz(k, 170, 136, 104), align: "left", valign: "top" });
    gfx(k, base, { x: m, y: H * 0.66, w: W / 2 - 2 * m, h: H * 0.34 - 200 * u });
    Lb(k, LABEL[k.s.type] || "", W / 2 + 30 * u, H * 0.65, W / 2 - m - 30 * u, { bg: base, color: alpha(f, 0.6), size: 22 });
    Tx(k, k.s.body, { x: W / 2 + 30 * u, y: H * 0.65 + 48 * u, w: W / 2 - m - 30 * u, h: H * 0.35 - 230 * u }, { bg: base, size: 31 * u, color: alpha(f, 0.86) });
    foot(k, base, { y: 112 });
  });

  D_("dz_giant", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k, 1), f = fg(base, k), hi = hiOn(k, base), big = markWord(k), all = bareT(k.s.title).replace(/[^\p{L}\p{N}₹%' ]/gu, "").trim() === big; ground(k, base);
    brand(k, m, 70 * u, 44 * u, f); micro(k, base);
    const kh = kick(k, base, m, 170 * u, W - 2 * m);
    const z = fit(ctx, k.T.caps || DL(k).caps ? big.toUpperCase() : big, { x: m - 8 * u, y: 170 * u + kh, w: W - 2 * m + 16 * u, h: H * 0.36, family: k.T.head, weight: k.T.hw, size: 520 * u, min: 90 * u, lh: 0.9, color: hi, maxLines: all ? 3 : 1, valign: "middle", track: -0.03 });
    gfx(k, base, { x: W * 0.62, y: z.bottom - 40 * u, w: W * 0.5, h: W * 0.5 }, { soft: true });
    const t = all ? z : head(k, base, { x: m, y: z.bottom + 30 * u, w: W * 0.84, h: H * 0.2 }, { size: sz(k, 84, 74, 64), align: "left" });
    Tx(k, k.s.body, { x: m, y: t.bottom + 30 * u, w: W * 0.72, h: H - 220 * u - t.bottom - 30 * u }, { bg: base, size: 33 * u, color: alpha(f, 0.82) });
    foot(k, base);
  });

  D_("dz_editorial", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k), f = fg(base, k), hi = hiOn(k, base); ground(k, base);
    const mt = fit(ctx, k.brand.toUpperCase(), { x: m, y: 52 * u, w: W - 2 * m, h: 130 * u, family: k.T.head, weight: k.T.hw, size: 150 * u, min: 50 * u, lh: 1, color: f, maxLines: 1, align: "center", track: 0.04 });
    ctx.fillStyle = f; ctx.fillRect(m, mt.bottom + 18 * u, W - 2 * m, 3 * u); ctx.fillRect(m, mt.bottom + 26 * u, W - 2 * m, 1 * u);
    ctx.save(); ctx.font = `500 ${21 * u}px ${k.T.body}`; ctx.letterSpacing = `${2.5 * u}px`; ctx.fillStyle = alpha(f, 0.7); ctx.fillText((LABEL[k.s.type] || "").toUpperCase(), m, mt.bottom + 66 * u); ctx.textAlign = "right"; ctx.fillText((k.handle || "").toUpperCase(), W - m, mt.bottom + 66 * u); ctx.restore();
    const top = mt.bottom + 110 * u;
    if (k.img) { const b = { x: m, y: top, w: W * 0.5, h: H - top - 150 * u }; pic(k, b, k.w.screen ? "rect" : DL(k).photo === "circle" ? "arch" : DL(k).photo); const x = m + b.w + 44 * u, w = W - m - x; const kh = kick(k, base, x, top, w); const t = head(k, base, { x, y: top + kh, w, h: H * 0.36 }, { size: sz(k, 104, 88, 74), align: "left" }); ctx.fillStyle = hi; ctx.fillRect(x, t.bottom + 28 * u, 60 * u, 4 * u); Tx(k, k.s.body, { x, y: t.bottom + 56 * u, w, h: H - 170 * u - t.bottom - 56 * u }, { bg: base, size: 30 * u }); }
    else { const kh = kick(k, base, m, top, W - 2 * m, "center"); const t = head(k, base, { x: m, y: top + kh, w: W - 2 * m, h: H * 0.38, valign: "middle" }, { size: sz(k, 150, 124, 100), align: "center" }); const body = bareT(k.s.body); if (body) { const by = t.bottom + 60 * u, cap = body[0].toUpperCase(), rest = body.slice(1); ctx.save(); ctx.font = `${k.T.hw} ${120 * u}px ${k.T.head}`; ctx.fillStyle = hi; ctx.fillText(cap, W * 0.16, by + 100 * u); const cw = ctx.measureText(cap).width; ctx.restore(); Tx(k, rest, { x: W * 0.16 + cw + 18 * u, y: by + 8 * u, w: W * 0.68 - cw - 18 * u, h: H - 170 * u - by }, { bg: base, size: 32 * u }); } }
    foot(k, base, { y: 104 });
  });

  D_("dz_card", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k), f0 = fg(base, k), d = DL(k); ground(k, base);
    gfx(k, base, { x: W * 0.4, y: -W * 0.15, w: W * 0.85, h: W * 0.85 }, { soft: !!k.img || !['circle', 'blob', 'arcs'].includes(DL(k).graphic) });
    brand(k, m, 70 * u, 44 * u, f0); micro(k, base);
    let cy = H * 0.3; if (k.img) { pic(k, { x: m + 40 * u, y: 150 * u, w: W - 2 * m - 80 * u, h: H * 0.38 }); cy = 150 * u + H * 0.38 + 40 * u; }
    const glass = darkC(base) || d.bg === "mesh", card = glass ? "rgba(255,255,255,0.1)" : mix(k.paper, "#FFFFFF", 0.6), cb = glass ? mix(base, "#FFFFFF", 0.1) : card, ch = H - 150 * u - cy, cr = Math.min(64, Math.max(18, d.radius || 36)) * u;
    ctx.save(); if (!glass) { ctx.shadowColor = "rgba(0,0,0,.16)"; ctx.shadowBlur = 60 * u; ctx.shadowOffsetY = 24 * u; } ctx.fillStyle = card; rr(ctx, m, cy, W - 2 * m, ch, cr); ctx.fill(); ctx.shadowColor = "transparent"; if (glass) { ctx.strokeStyle = "rgba(255,255,255,.22)"; ctx.lineWidth = 2 * u; ctx.stroke(); } ctx.restore();
    const p = 56 * u, x = m + p, w = W - 2 * m - 2 * p; k.under = cb; const kh = kick(k, cb, x, cy + p, w);
    const t = head(k, cb, { x, y: cy + p + kh, w, h: ch * (k.img ? 0.5 : 0.56) - kh }, { size: sz(k, 120, 100, 84), align: "left" });
    Tx(k, k.s.body, { x, y: t.bottom + 26 * u, w, h: cy + ch - p - (k.s.cta ? 100 * u : 0) - t.bottom - 26 * u }, { bg: cb, size: 32 * u, color: alpha(fg(cb, k), 0.82) });
    if (k.s.cta) cta(k, k.s.cta, x, cy + ch - p - 70 * u, hiOn(k, cb), "left");
    k.under = base; micro(k, base, false);
  });

  D_("dz_product", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k), f = fg(base, k), hi = hiOn(k, base), d = DL(k), c = d.align === "center"; ground(k, base);
    brand(k, m, 70 * u, 44 * u, f); micro(k, base);
    const kh = kick(k, base, m, 160 * u, W - 2 * m, c ? "center" : "left");
    const t = head(k, base, { x: m, y: 160 * u + kh, w: W - 2 * m, h: H * 0.24 }, { size: sz(k, 124, 104, 88) });
    const zb = { x: W * 0.1, y: t.bottom + 40 * u, w: W * 0.8, h: H - 270 * u - t.bottom - 40 * u - (k.s.body ? 40 * u : 0) }, s = Math.min(zb.w, zb.h), cx = zb.x + zb.w / 2, cy = zb.y + zb.h / 2;
    const plate = { x: cx - s * 0.5, y: cy - s * 0.5, w: s, h: s };
    if (["circle", "blob", "arcs", "orbit"].includes(d.graphic)) gfx(k, base, plate, { soft: !!(k.img && !k.cut && !k.w.screen) });
    else if (!k.img || k.cut || k.w.screen) { ctx.fillStyle = contrast(k.main, base) > 1.15 ? k.main : mix(base, hi, darkC(base) ? 0.3 : 0.24); shapePath(ctx, k, plate, d.photo === "arch" ? "arch" : "circle"); ctx.fill(); } // a full photo needs no disc behind it
    if (!pic(k, { x: zb.x + zb.w * 0.08, y: zb.y + zb.h * 0.04, w: zb.w * 0.84, h: zb.h * 0.92 }, d.photo === "rect" ? "rounded" : d.photo)) markOn(k, cx, cy, s * 0.5, d.graphic === "circle" || d.graphic === "blob" || d.graphic === "sticker" ? hi : base);
    Tx(k, k.s.body, { x: m, y: H - 240 * u, w: W - 2 * m, h: 80 * u }, { bg: base, size: 31 * u, weight: 500, maxLines: 2, align: c ? "center" : "left", color: alpha(f, 0.84) });
    foot(k, base, { y: 112 });
  });

  D_("dz_photo", (k) => {
    const { ctx, W, H, u, m } = k; if (!k.img || k.cut || k.w.screen) return F.dz_product.draw(k);
    pic(k, { x: 0, y: 0, w: W, h: H }, "rect"); const g = ctx.createLinearGradient(0, H * 0.35, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, alpha(darkC(k.ink) ? k.ink : "#0B0B0C", 0.88)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const base = darkC(k.ink) ? k.ink : "#0B0B0C"; k.under = "#000000"; brand(k, m, 70 * u, 44 * u, "#FFFFFF");
    const tb = head(k, base, { x: m, y: 0, w: W - 2 * m, h: H * 0.3 }, { draw: false, size: sz(k, 130, 110, 92), align: "left" }), bodyH = k.s.body ? 110 * u : 0, ty = H - 190 * u - bodyH - tb.height;
    const kh = kick(k, base, m, ty - 66 * u, W - 2 * m); head(k, base, { x: m, y: ty, w: W - 2 * m, h: tb.height + 4 * u }, { size: tb.size, align: "left" });
    Tx(k, k.s.body, { x: m, y: ty + tb.height + 24 * u, w: W * 0.8, h: bodyH }, { bg: base, size: 31 * u, color: "rgba(255,255,255,.85)" });
    foot(k, base, { y: 110 });
  });

  D_("dz_chat", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k), f = fg(base, k), hi = hiOn(k, base), d = DL(k), rad = Math.max(26, Math.min(60, d.radius || 40)) * u; ground(k, base);
    gfx(k, base, { x: W * 0.55, y: -W * 0.1, w: W * 0.6, h: W * 0.6 }, { soft: true });
    brand(k, m, 70 * u, 44 * u, f); micro(k, base);
    const kh = kick(k, base, m, 170 * u, W - 2 * m);
    const msg = bareT(k.s.title), bw = W * 0.78, inBg = darkC(base) ? mix(base, "#FFFFFF", 0.14) : mix(base, darkC(k.ink) ? k.ink : "#000000", 0.07);
    ctx.font = `500 ${54 * u}px ${k.T.body}`; const ms = fit(ctx, msg, { x: 0, y: 0, w: bw - 80 * u, h: H * 0.3, family: k.T.body, weight: 500, size: 76 * u, min: 34 * u, lh: 1.2, draw: false });
    const rs0 = bareT(k.s.body) ? fit(ctx, bareT(k.s.body), { x: 0, y: 0, w: bw - 84 * u, h: H * 0.22, family: k.T.body, weight: 500, size: 54 * u, min: 28 * u, lh: 1.24, draw: false }).height + 150 * u : 0, w1 = Math.min(bw, ms.wide + 84 * u), h1 = ms.height + 76 * u, y1 = Math.max(200 * u + kh + 40 * u, (H - h1 - rs0 - 90 * u) / 2);
    item(k, m + w1 / 2, y1 + h1 / 2, () => { ctx.fillStyle = inBg; rr(ctx, m, y1, w1, h1, rad); ctx.fill(); ctx.beginPath(); ctx.moveTo(m + 8 * u, y1 + h1 - 30 * u); ctx.quadraticCurveTo(m - 6 * u, y1 + h1 + 8 * u, m - 18 * u, y1 + h1 + 6 * u); ctx.quadraticCurveTo(m + 20 * u, y1 + h1, m + 46 * u, y1 + h1 - 10 * u); ctx.fill(); fit(ctx, msg, { x: m + 42 * u, y: y1 + 35 * u, w: w1 - 84 * u, h: ms.height + 4 * u, family: k.T.body, weight: 500, size: ms.size, min: 34 * u, lh: 1.2, color: fg(inBg, k) }); });
    ctx.save(); ctx.font = `500 ${22 * u}px ${k.T.body}`; ctx.fillStyle = alpha(f, 0.5); ctx.fillText("Read", m + 8 * u, y1 + h1 + 44 * u); ctx.restore();
    const rep = bareT(k.s.body);
    if (rep) { const rs = fit(ctx, rep, { x: 0, y: 0, w: bw - 84 * u, h: H * 0.22, family: k.T.body, weight: 500, size: 54 * u, min: 28 * u, lh: 1.24, draw: false }), w2 = Math.min(bw, rs.wide + 84 * u), h2 = rs.height + 60 * u, x2 = W - m - w2, y2 = y1 + h1 + 90 * u, outBg = hi;
      item(k, x2 + w2 / 2, y2 + h2 / 2, () => { ctx.fillStyle = outBg; rr(ctx, x2, y2, w2, h2, rad); ctx.fill(); fit(ctx, rep, { x: x2 + 42 * u, y: y2 + 30 * u, w: w2 - 84 * u, h: rs.height + 4 * u, family: k.T.body, weight: 500, size: rs.size, min: 28 * u, lh: 1.24, color: fg(outBg, k) }); });
      ctx.save(); ctx.font = `600 ${22 * u}px ${k.T.body}`; ctx.fillStyle = alpha(f, 0.55); ctx.textAlign = "right"; ctx.fillText(k.brand, W - m - 8 * u, y2 + h2 + 40 * u); ctx.restore(); }
    foot(k, base, { cta: false });
  });

  D_("dz_quote", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k, 1), f = fg(base, k), hi = hiOn(k, base); ground(k, base);
    gfx(k, base, { x: -W * 0.2, y: H * 0.62, w: W * 0.7, h: W * 0.7 }, { soft: true });
    brand(k, m, 70 * u, 44 * u, f); micro(k, base);
    ctx.save(); ctx.font = `${k.T.hw} ${360 * u}px ${/Mono|Grotesk|Sans|Tight|Sora|Manrope|Archivo|Anton|Bebas/.test(k.T.head) ? "'Instrument Serif'" : k.T.head}`; ctx.fillStyle = hi; ctx.fillText("“", m - 14 * u, 470 * u); ctx.restore();
    const t = head(k, base, { x: m, y: 400 * u, w: W - 2 * m, h: H * 0.38, valign: "top" }, { size: sz(k, 140, 116, 96), align: "left" });
    ctx.fillStyle = alpha(f, 0.6); ctx.fillRect(m, t.bottom + 44 * u, 50 * u, 3 * u); kick(k, base, m + 70 * u, t.bottom + 28 * u, W - 2 * m - 70 * u);
    Tx(k, k.s.body, { x: m, y: t.bottom + 100 * u, w: W * 0.78, h: H - 210 * u - t.bottom - 100 * u }, { bg: base, size: 32 * u, color: alpha(f, 0.82) });
    foot(k, base);
  });

  D_("dz_tip", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k), f = fg(base, k), hi = hiOn(k, base); ground(k, base);
    brand(k, m, 70 * u, 44 * u, f); micro(k, base);
    const nb = { x: m, y: 150 * u, w: W * 0.5, h: H * 0.24 }; ctx.save(); ctx.font = `${k.T.hw} ${nb.h}px ${k.T.head}`; ctx.textBaseline = "top"; if (DL(k).graphic === "numeral" || DL(k).em === "italic") { ctx.strokeStyle = hi; ctx.lineWidth = 3 * u; ctx.strokeText("01", nb.x - 6 * u, nb.y); } else { ctx.fillStyle = hi; ctx.fillText("01", nb.x - 6 * u, nb.y); } ctx.restore();
    gfx(k, base, { x: W * 0.6, y: 150 * u, w: W * 0.32, h: H * 0.2 }, { kind: DL(k).graphic === "numeral" ? "dots" : undefined });
    const kh = kick(k, base, m, nb.y + nb.h + 30 * u, W - 2 * m);
    const t = head(k, base, { x: m, y: nb.y + nb.h + 30 * u + kh, w: W - 2 * m, h: H * 0.32 }, { size: sz(k, 112, 96, 82), align: "left" });
    ctx.fillStyle = alpha(f, 0.2); ctx.fillRect(m, t.bottom + 36 * u, W - 2 * m, 2 * u);
    Tx(k, k.s.body, { x: m, y: t.bottom + 64 * u, w: W * 0.8, h: H - 200 * u - t.bottom - 64 * u }, { bg: base, size: 33 * u, color: alpha(f, 0.84) });
    foot(k, base);
  });

  D_("dz_stack", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k, 1), f = fg(base, k), hi = hiOn(k, base), big = (markWord(k) || k.brand).toUpperCase(); ground(k, base);
    ctx.save(); ctx.font = `${k.T.hw} ${200 * u}px ${k.T.head}`; ctx.strokeStyle = alpha(f, 0.16); ctx.lineWidth = 2 * u; const tw = ctx.measureText(big + "  ").width; for (let y = 60 * u, j = 0; y < H + 200 * u; y += 190 * u, j++) for (let x = -((j * 180 * u) % tw); x < W; x += tw) ctx.strokeText(big, x, y + 150 * u); ctx.restore();
    const tb = head(k, hi, { x: m + 30 * u, y: 0, w: W - 2 * m - 60 * u, h: H * 0.36 }, { draw: false, size: sz(k, 140, 116, 96), align: "center" }), bh = tb.height + 120 * u, by = (H - bh) / 2 - 40 * u;
    k.under = hi; ctx.fillStyle = hi; rr(ctx, m, by, W - 2 * m, bh, Math.min(40, DL(k).radius || 0) * u); ctx.fill();
    head(k, hi, { x: m + 30 * u, y: by + 60 * u, w: W - 2 * m - 60 * u, h: tb.height + 4 * u }, { size: tb.size, align: "center", em: fg(hi, k), emItalic: DL(k).em === "italic" });
    k.under = base; brand(k, W / 2, 70 * u, 44 * u, f, "center");
    Tx(k, k.s.body, { x: W * 0.12, y: by + bh + 50 * u, w: W * 0.76, h: H - 190 * u - by - bh - 50 * u }, { bg: base, size: 32 * u, align: "center", color: alpha(f, 0.86) });
    if (k.s.cta) cta(k, k.s.cta, W / 2, H - 150 * u, hi, "center"); else micro(k, base, false);
  });

  D_("dz_split", (k) => {
    const { ctx, W, H, u, m } = k, base = groundOf(k), f = fg(base, k), hi = hiOn(k, base), panel = contrast(k.main, base) > 1.3 ? k.main : hi, tall = H / W > 1.12; ground(k, base);
    const pb = tall ? { x: 0, y: 0, w: W, h: H * 0.46 } : { x: 0, y: 0, w: W * 0.46, h: H };
    ctx.save(); ctx.beginPath(); if (tall) { ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, pb.h - 70 * u); ctx.lineTo(0, pb.h + 30 * u); } else { ctx.moveTo(0, 0); ctx.lineTo(pb.w + 60 * u, 0); ctx.lineTo(pb.w - 40 * u, H); ctx.lineTo(0, H); } ctx.closePath(); ctx.clip(); ctx.fillStyle = panel; ctx.fillRect(0, 0, W, H); k.under = panel;
    if (k.img && !k.cut && !k.w.screen) pic(k, { x: 0, y: 0, w: tall ? W : pb.w + 60 * u, h: tall ? pb.h + 30 * u : H }, "rect");
    else { gfx(k, panel, { x: pb.w * 0.15, y: pb.h * 0.1, w: pb.w * 0.7, h: pb.h * 0.8 }, { soft: true }); if (!pic(k, { x: pb.w * 0.18, y: pb.h * 0.1, w: pb.w * 0.64, h: pb.h * 0.78 })) markOn(k, pb.w / 2, pb.h / 2, Math.min(pb.w, pb.h) * 0.5, panel); }
    ctx.restore(); k.under = base;
    const tx = tall ? { x: m, y: pb.h + 70 * u, w: W - 2 * m } : { x: pb.w + 80 * u, y: 150 * u, w: W - pb.w - 80 * u - m };
    const kh = kick(k, base, tx.x, tx.y, tx.w); const t = head(k, base, { x: tx.x, y: tx.y + kh, w: tx.w, h: tall ? H * 0.22 : H * 0.42 }, { size: sz(k, 120, 100, 84), align: "left" });
    Tx(k, k.s.body, { x: tx.x, y: t.bottom + 24 * u, w: tx.w, h: H - 200 * u - t.bottom - 24 * u }, { bg: base, size: 31 * u, color: alpha(f, 0.84) });
    foot(k, base, { brand: true });
  });

  D_("dz_bento", (k) => { // a bento grid: headline tile, product tile, a graphic tile and the words that sell it
    const { ctx, W, H, u, m } = k, d = DL(k), base = groundOf(k), f = fg(base, k), hi = hiOn(k, base), g = 18 * u, r = Math.max(14, Math.min(48, d.radius || 28)) * u; ground(k, base);
    const t1 = contrast(k.main, base) > 1.25 ? k.main : k.ink, t2 = hi, t3 = mix(base, darkC(base) ? "#FFFFFF" : k.ink, 0.07), top = 130 * u, gw = W - 2 * m, h1 = (H - top - 150 * u) * 0.5, y2 = top + h1 + g, h2 = H - 150 * u - y2, w2 = (gw - g) * 0.46, x3 = m + w2 + g, w3 = gw - w2 - g;
    brand(k, m, 52 * u, 44 * u, f); micro(k, base);
    const tile = (x, y, w, h, c) => { ctx.fillStyle = c; rr(ctx, x, y, w, h, r); ctx.fill(); };
    tile(m, top, gw, h1, t1); k.under = t1; const kh = kick(k, t1, m + 44 * u, top + 40 * u, gw - 88 * u);
    head(k, t1, { x: m + 44 * u, y: top + 40 * u + kh, w: gw - 88 * u, h: h1 - 80 * u - kh, valign: "bottom" }, { size: sz(k, 120, 100, 86), align: "left" });
    tile(m, y2, w2, h2, t2); k.under = t2; ctx.save(); rr(ctx, m, y2, w2, h2, r); ctx.clip(); if (!pic(k, { x: m + 20 * u, y: y2 + 20 * u, w: w2 - 40 * u, h: h2 - 40 * u }, "rounded")) { gfx(k, t2, { x: m + w2 * 0.1, y: y2 + h2 * 0.1, w: w2 * 0.8, h: h2 * 0.8 }, { soft: true }); markOn(k, m + w2 / 2, y2 + h2 / 2, w2 * 0.42, t2); } ctx.restore();
    const hb = h2 * 0.36; tile(x3, y2, w3, hb, t3); k.under = t3; ctx.save(); rr(ctx, x3, y2, w3, hb, r); ctx.clip(); gfx(k, t3, { x: x3 + w3 * 0.55, y: y2 - hb * 0.1, w: w3 * 0.6, h: hb * 1.2 }, { kind: ["none", "rules", "grid", "frame"].includes(d.graphic) ? "dots" : d.graphic }); ctx.restore();
    Lb(k, LABEL[k.s.type] || k.brand, x3 + 32 * u, y2 + hb / 2 - 14 * u, w3 * 0.5, { bg: t3, size: 22 });
    const yb = y2 + hb + g, hbb = h2 - hb - g; tile(x3, yb, w3, hbb, t3); Tx(k, k.s.body, { x: x3 + 32 * u, y: yb + 28 * u, w: w3 - 64 * u, h: hbb - (k.s.cta ? 110 : 56) * u }, { bg: t3, size: 29 * u });
    if (k.s.cta) cta(k, k.s.cta, x3 + 32 * u, yb + hbb - 92 * u, hi === t3 ? k.ink : hi, "left");
    k.under = base; foot(k, base, { y: 100, cta: false });
  });

  D_("dz_type", (k) => { // pure typography: the headline is the picture, set big with a column of small print
    const { ctx, W, H, u, m } = k, base = groundOf(k, 1), f = fg(base, k), hi = hiOn(k, base); ground(k, base);
    ctx.fillStyle = alpha(f, 0.9); ctx.fillRect(m, 118 * u, W - 2 * m, 2 * u); ctx.fillRect(m, H - 210 * u, W - 2 * m, 2 * u);
    ctx.save(); ctx.font = `500 ${22 * u}px ${k.T.body}`; ctx.letterSpacing = `${2.5 * u}px`; ctx.fillStyle = alpha(f, 0.7); ctx.fillText(k.brand.toUpperCase(), m, 92 * u); ctx.textAlign = "right"; ctx.fillText((k.s.trend ? k.s.trend : LABEL[k.s.type] || "").toUpperCase(), W - m, 92 * u); ctx.restore();
    head(k, base, { x: m - 6 * u, y: 150 * u, w: W - 2 * m + 12 * u, h: H - 400 * u, valign: "middle" }, { size: sz(k, 260, 210, 160), align: "left", lh: 0.92 });
    Tx(k, k.s.body, { x: m, y: H - 186 * u, w: W * 0.56, h: 100 * u }, { bg: base, size: 27 * u, color: alpha(f, 0.82) });
    if (k.s.cta) cta(k, k.s.cta, W - m, H - 182 * u, hi, "right"); else micro(k, base, false);
    ctx.save(); ctx.font = `500 ${21 * u}px ${k.T.body}`; ctx.fillStyle = alpha(f, 0.55); ctx.textAlign = "right"; ctx.fillText(DL(k).line || "", W - m, H - 66 * u); ctx.restore();
  });

  // ---------------------------------------------------------------- hero objects: type behind, around and across them
  D_("dz_depth", (k) => { // giant type behind the object, the object standing in front of it
    const { ctx, W, H, u, m } = k, base = groundOf(k), f = fg(base, k), hi = hiOn(k, base), big = (markWord(k) || k.brand).toUpperCase(); ground(k, base);
    brand(k, m, 64 * u, 44 * u, f); micro(k, base);
    ctx.save(); const g = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, W * 0.6); g.addColorStop(0, alpha(hi, darkC(base) ? 0.35 : 0.25)); g.addColorStop(1, alpha(hi, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
    fit(ctx, big, { x: m - 14 * u, y: H * 0.1, w: W - 2 * m + 28 * u, h: H * 0.46, family: k.T.head, weight: k.T.hw, size: 640 * u, min: 120 * u, lh: 0.84, color: hi, maxLines: 2, valign: "middle", align: "center", track: -0.035 });
    if (!pic(k, { x: W * 0.1, y: H * 0.13, w: W * 0.8, h: H * 0.56 })) markOn(k, W / 2, H * 0.4, W * 0.4, base);
    const t = head(k, base, { x: m, y: H * 0.71, w: W - 2 * m, h: H * 0.12 }, { size: sz(k, 70, 62, 54), align: "center" });
    Tx(k, k.s.body, { x: W * 0.12, y: t.bottom + 14 * u, w: W * 0.76, h: H - 150 * u - t.bottom - 14 * u }, { bg: base, size: 28 * u, align: "center", color: alpha(f, 0.82), maxLines: 2 });
    foot(k, base, { y: 96 });
  });

  D_("dz_orbit", (k) => { // the object on a disc, the campaign's words running round it
    const { ctx, W, H, u, m } = k, base = groundOf(k, 1), f = fg(base, k), hi = hiOn(k, base), cx = W / 2, cy = H * 0.4, R0 = W * 0.33; ground(k, base);
    brand(k, m, 64 * u, 44 * u, f); micro(k, base);
    ctx.fillStyle = hi; ctx.beginPath(); ctx.arc(cx, cy, R0, 0, 7); ctx.fill(); k.under = hi;
    const ring = ` ${(DL(k).line || k.brand)} ✦ ${k.brand} ✦ ${LABEL[k.s.type] || ""} ✦`.toUpperCase(), rr0 = R0 + 46 * u;
    ctx.save(); ctx.font = `${k.T.hw} ${30 * u}px ${k.T.head}`; ctx.fillStyle = f; ctx.textAlign = "center"; ctx.textBaseline = "middle"; const per = ctx.measureText(ring).width, n = Math.max(1, Math.round((Math.PI * 2 * rr0) / per)), full = ring.repeat(n), step = (Math.PI * 2) / [...full].length, spin = live() ? A.t * 0.25 : 0;
    [...full].forEach((ch, i) => { ctx.save(); ctx.translate(cx, cy); ctx.rotate(i * step + spin); ctx.fillText(ch, 0, -rr0); ctx.restore(); }); ctx.restore();
    if (!pic(k, { x: cx - R0 * 1.15, y: cy - R0 * 1.25, w: R0 * 2.3, h: R0 * 2.3 })) markOn(k, cx, cy, R0 * 1.1, hi);
    k.under = base; const t = head(k, base, { x: m, y: cy + rr0 + 60 * u, w: W - 2 * m, h: H * 0.16 }, { size: sz(k, 80, 70, 60), align: "center" });
    Tx(k, k.s.body, { x: W * 0.12, y: t.bottom + 12 * u, w: W * 0.76, h: H - 150 * u - t.bottom - 12 * u }, { bg: base, size: 28 * u, align: "center", color: alpha(f, 0.82), maxLines: 2 });
    foot(k, base, { y: 96 });
  });

  D_("dz_extrude", (k) => { // a 3D-extruded headline, tilted, with the object breaking out of the corner
    const { ctx, W, H, u, m } = k, base = groundOf(k), f = fg(base, k), hi = hiOn(k, base), shade = mix(hi, "#000000", 0.45), d = DL(k); ground(k, base);
    gfx(k, base, { x: -W * 0.1, y: H * 0.55, w: W * 0.7, h: W * 0.7 }, { soft: true });
    brand(k, m, 64 * u, 44 * u, f); micro(k, base);
    const txt = bareT(k.s.title), o = { x: m, y: H * 0.13, w: W - 2 * m, h: H * 0.4, family: k.T.head, weight: k.T.hw, caps: k.T.caps || d.scale === "huge", size: sz(k, 170, 140, 116), min: 50 * k.u, lh: 0.98, track: -0.02 };
    ctx.save(); ctx.translate(W / 2, H * 0.33); ctx.rotate(-0.07); ctx.translate(-W / 2, -H * 0.33);
    const top = fit(ctx, txt, { ...o, draw: false }), face = f, side = contrast(hi, f) > 1.6 ? hi : shade; // a face that reads, sides in the accent
    if (A && A.rec) fit(ctx, txt, { ...o, color: face }); // the design check reads the words once
    else item(k, W / 2, H * 0.33, () => { for (let i = 11; i >= 1; i--) fit(ctx, txt, { ...o, x: o.x + i * 1.25 * u, y: o.y + i * 1.25 * u, color: i === 11 ? alpha("#000000", 0.28) : side }); fit(ctx, txt, { ...o, color: face }); }, "slam");
    ctx.restore();
    const ob = { x: W * 0.36, y: Math.max(top.bottom + 10 * u, H * 0.42), w: W * 0.62, h: H * 0.42 };
    if (!pic(k, ob)) markOn(k, ob.x + ob.w / 2, ob.y + ob.h / 2, ob.w * 0.5, base);
    kick(k, base, m, H * 0.6, W * 0.34); Tx(k, k.s.body, { x: m, y: H * 0.66, w: W * 0.32, h: H * 0.2 }, { bg: base, size: 27 * u, color: alpha(f, 0.84) });
    foot(k, base, { y: 96 });
  });
  /* a post with a hero object never hides it: a words-only layout hands over to one of the hero layouts */
  const HERO = ["dz_depth", "dz_orbit", "dz_extrude"], PHOTO = ["dz_photo", "dz_split", "dz_editorial"];
  ["dz_poster", "dz_swiss", "dz_giant", "dz_quote", "dz_tip", "dz_type", "dz_stack", "dz_chat"].forEach((name) => {
    const own = F[name].draw; F[name].draw = (k) => { if (k.img) { const l = k.cut ? HERO : PHOTO, pick = l[(Object.keys(LABEL).indexOf(k.s.type) + (k.w.seed || 0)) % l.length]; return F[pick].draw(k); } own(k); };
  });

  // The scene and its copy occupy complementary regions of the same artboard.
  // Use the existing type engine so edits, motion and PNG export use identical line breaks.
  F.directed = { name: "From your brief", draw(k) {
    const plan = k.w.boards?.[k.s.type || "product"];
    if (!plan) return F.dz_poster.draw(k);
    const { ctx, W, H, u, s } = k;
    const { copy, align } = plan;
    const horizontal = copy === "left" || copy === "right";
    const first = copy === "left" || copy === "top";
    const hasImage = k.img && plan.mode !== "type";
    const bleed = hasImage && plan.mode === "bleed";
    const copyLength = (s.body || "").length + (s.title || "").length;
    const space = copyLength > 150 ? .56 : copyLength > 90 ? .48 : .35;
    const fraction = hasImage ? Math.max(plan.share, horizontal ? .42 : space) : 1;
    const cw = horizontal ? W * fraction : W, ch = horizontal ? H : H * fraction;
    const cx = first ? 0 : W - cw, cy = first ? 0 : H - ch;
    const pad = Math.min(W * .059, cw * .098, ch * .108);
    const bg = k.w.pal[plan.ground] || k.paper;
    const color = fg(bg, k);
    k.under = bg;
    ground(k, bg);
    if (hasImage && plan.imageOnly) {
      k.hit = {x:0,y:0,w:W,h:H};
      pic({...k, cut:false, w:{...k.w, screen:false}}, k.hit, "rect");
      return;
    }
    if (bleed) {
      k.hit = {x:0,y:0,w:W,h:H};
      pic({...k, cut:false, w:{...k.w, screen:false}}, k.hit, "rect");
      const x = horizontal ? W : 0, y = horizontal ? 0 : H;
      const shade = ctx.createLinearGradient(first ? 0 : x, first ? 0 : y, first ? x : 0, first ? y : 0);
      shade.addColorStop(0, alpha(bg, .96));
      shade.addColorStop(fraction * .82, alpha(bg, .79));
      shade.addColorStop(Math.min(1, fraction + .21), alpha(bg, 0));
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, W, H);
    } else if (hasImage) {
      const inset = plan.mode === "inset" || k.cut ? W * plan.inset : 0;
      const frame = {
        x:(horizontal && first ? cw : 0) + inset,
        y:(!horizontal && first ? ch : 0) + inset,
        w:(horizontal ? W - cw : W) - 2 * inset,
        h:(horizontal ? H : H - ch) - 2 * inset
      };
      if (plan.frame) {
        const [x,y,w,h] = plan.frame;
        Object.assign(frame, {x:x*W, y:y*H, w:w*W, h:h*H});
      }
      k.hit = frame;
      if (k.cut) gfx(k, bg, frame);
      ctx.save();
      if (k.cut && ["mono","duotone"].includes(DL(k).treat)) ctx.filter = "grayscale(1)";
      const uploaded = k.doc.library?.some(a => a.id === s.img && a.kind === "product");
      pic(uploaded ? k : {...k, w:{...k.w, screen:false}}, frame, inset ? DL(k).photo : "rect");
      ctx.restore();
    } else {
      gfx(k, bg, { x:first ? W * .5 : 0, y:first ? H * .46 : 0, w:W * .66, h:H * .56 }, {soft:true});
    }

    const x = cx + pad, width = cw - pad * 2;
    const anchor = align === "center" ? cx + cw / 2 : align === "right" ? cx + cw - pad : x;
    const logoH = Math.min(48 * u, ch * .084);
    const brandY = cy + pad;
    const logo = s.logo !== false && !DL(k).hideLogo;
    const body = !DL(k).headlineOnly && s.body;
    const action = !DL(k).hideAction && s.cta;
    if (logo) {
      if (k.logo) brand(k, anchor, brandY, logoH, color, align);
      else fit(ctx, k.brand, {x,y:brandY,w:width,h:logoH,family:k.T.body,weight:700,
        size:logoH * .84,min:18*u,color,align});
    }
    const top = brandY + (!logo ? 0 : logoH + pad * .54);
    const bottom = cy + ch - pad;
    const room = bottom - top;
    const bodyH = body ? Math.min(room * .34, (horizontal ? 230 : 148) * u) : 0;
    const actionH = action ? Math.min(room * .16, 66*u) : 0;
    const gap = Math.min(28*u,room * .045);
    const titleH = room - bodyH - actionH - gap * (Number(!!body) + Number(!!action));
    const accent = [k.accent,k.main,color].find(c => contrast(c,bg) >= 4.5) || color;
    const size = W * plan.scale * (hasImage ? 1 : 1.28);
    const centerTitle = !hasImage && align === "center";
    const title = head(k, bg, {x,y:top,w:width,h:titleH}, {
      size, min:24*u, align, valign:centerTitle || (hasImage && !horizontal) ? "middle" : first ? "top" : "bottom",
      color, em:DL(k).em === "marker" ? fg(hiOn(k,bg), k) : accent
    });
    const bodyY = Math.min(top + titleH, title.bottom) + gap;
    if (body) Tx(k,body,{x,y:bodyY,w:width,h:bodyH},{align,color,size:Math.min(38*u,bodyH*.48),lh:1.2,min:19*u});
    if (action) Tx(k,action,{x,y:bottom-actionH,w:width,h:actionH},{align,color:accent,weight:700,size:32*u,min:19*u,valign:"bottom"});
    grainUp(k);
  }};
  R.FORMS = F;
  F.photo.weight = F.poster.weight = 1;

  /* which format this slide takes: chosen by hand, by the art director, or by what the slide is for */
  const KIND_FORMS = { cover: ["poster", "photo", "magazine", "sign"], point: ["note", "poster", "window", "sign"], stat: ["calendar", "tag", "stamp", "poster"], quote: ["letter", "note", "chalk"], chat: ["phone"], product: ["packshot", "stamp", "matchbox", "tag"], cta: ["sign", "poster", "matchbox"] };
  function formOf(doc, s, i) {
    const w = worldOf(doc);
    if (!s.form && s.single && w.boards?.[s.type || "product"]) return "directed";
    let f = s.form || (w.forms || {})[s.type] || null;
    if (!f) { const own = (w.sets || {})[s.kind], l = own && own.length ? own : KIND_FORMS[s.kind] || KIND_FORMS.point; f = l[i % l.length]; }
    const img = s.img && (doc.library || []).some((a) => a.id === s.img), F0 = F[f] || F.poster;
    if (F0.needs === "photo" && !img) f = s.kind === "product" ? "matchbox" : "poster";
    if (F0.needs === "details" && !((s.props || {})[f] || s.details || []).length && String(s.body || "").length < 12) f = "poster";
    return F[f] ? f : "poster";
  }
  R.formOf = formOf;

  R.worldSlide = function (ctx, W, H, doc, slide, i, n, carousel) {
    const k = K(ctx, W, H, doc, slide, i, n); ctx.save(); ctx.clearRect(0, 0, W, H);
    try { const f = (k.form = formOf(doc, slide, i)); ctx.save(); F[f].draw(k); ctx.restore(); if (carousel && n > 1) pager(k); finish(k, 0.06); } catch (e) { console.error("world", e); }
    ctx.restore(); return k.hit || k.c.hit;
  };
  /* the piece moving: t seconds into a clip that lasts dur */
  R.motion = function (ctx, W, H, doc, slide, t, dur) {
    const k = K(ctx, W, H, doc, slide, 0, 1); ctx.save(); ctx.clearRect(0, 0, W, H);
    try { const f = (k.form = formOf(doc, slide, 0)); ctx.save(); play(k, f, t, dur); ctx.restore(); finish(k, 0.06); } catch (e) { console.error("motion", e); }
    ctx.restore();
  };
  const run = (doc, slide, W, H, a) => { const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const k = K(cv.getContext("2d"), W, H, doc, slide, 0, 1), f = (k.form = formOf(doc, slide, 0)); A = { t: 1e6, q: 0, step: 0.2, depth: 0, hand: k.T.hand, ...a }; try { F[f].draw(k); } finally { var out = A; A = null; } return out; };
  /* the design check: words on words, a drawing over words, words out of their box, words too small to read on a phone */
  R.check = function (doc, slide, W = 1080, H = 1350) {
    const rec = run(doc, slide, W, H, { rec: [] }).rec, u = W / 1080, bad = [], cross = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    rec.forEach((a, i) => {
      if (a.kind === "text") { if (a.over > 14 * u) bad.push("over"); if (a.size < 19 * u) bad.push("small"); if (a.x < -4 || a.y < -4 || a.x + a.w > W + 4 || a.y + a.h > H + 4) bad.push("out"); }
      rec.slice(i + 1).forEach((b) => { if (a.kind !== "text") return; const z = cross(a, b), min = Math.min(a.w * a.h, b.w * b.h); if (min && z / min > (b.kind === "text" ? 0.22 : 0.3)) bad.push(b.kind === "text" ? "words" : "thing"); });
    });
    return bad;
  };
  /* every direction, every post: a piece that fails the check is made as something else that suits that world */
  R.tune = function (doc) {
    const [W, H] = R.ASPECTS[doc.look.aspect] || R.ASPECTS["4:5"], out = [];
    (doc.worlds || []).forEach((w, wi) => { const d = { ...doc, look: { ...doc.look, theme: "world", world: wi } }; (doc.posts || []).forEach((s) => { if (s.form || (s.theme && s.theme !== "world") || w.boards?.[s.type]) return; let bad; try { bad = R.check(d, s, W, H).length; } catch (_) { bad = 9; } if (!bad) return; const used = Object.values(w.forms || {}), tries = (w.dl ? Object.keys(F).filter((f) => f.startsWith("dz_")) : [...Object.keys(s.props || {}), ...Object.values(w.sets || {}).flat(), "poster", "sign", "film", "tv", "news", "note", "window"]).filter((f, i, l) => F[f] && l.indexOf(f) === i && !used.includes(f) && !(F[f].needs === "photo" && !s.img) && !(F[f].needs === "details" && !((s.props || {})[f] || []).length));
      for (const f of tries) { const was = (w.forms = { ...w.forms })[s.type]; w.forms[s.type] = f; let b2; try { b2 = R.check(d, s, W, H).length; } catch (_) { b2 = 9; } if (b2 < bad) { bad = b2; out.push([wi, s.type, was, f]); if (!b2) break; } else w.forms[s.type] = was; } }); });
    return out;
  };
  /* what the reel sounds like: [{t, kind}] */
  const _baseSfx = R.sfx;
  R.sfx = function (doc, T, W = 540, H = 960) {
    if (doc.reel.style || !R.isWorld(doc) || (doc.reel.scenes || []).some((s) => (s.visual || {}).type === "video")) return _baseSfx ? _baseSfx(doc, T) : [];
    const out = [], w = worldOf(doc);
    T.scenes.forEach((x, i) => { if (i && x.s.transition && x.s.transition !== "cut") out.push({ t: x.start, kind: { tear: "tear", page: "paper", stamp: "stamp", blinds: "clack", iris: "whoosh", shift: "whoosh", whip: "whoosh", flash: "hit" }[x.s.transition] || "whoosh" });
      const piece = pieceOf(doc, x.s); if (!piece) return; const n = run(doc, piece, W, H, {}).q, step = Math.min(0.2, (Math.min(x.dur, 5) * 0.55) / Math.max(4, n)); let last = -1; run(doc, piece, W, H, { ev: [], step }).ev.forEach((e) => { if (e.t < x.dur - 0.1 && e.t - last > 0.14) { out.push({ t: +(x.start + e.t).toFixed(2), kind: e.kind }); last = e.t; } }); });
    out.push({ t: +(T.endStart + 0.12).toFixed(2), kind: "stamp" }); return out;
  };
  R.motionSfx = function (doc, slide, dur) { const n = run(doc, slide, 540, 675, {}).q, step = Math.min(0.2, (Math.min(dur, 5) * 0.55) / Math.max(4, n)), out = []; let last = -1; run(doc, slide, 540, 675, { ev: [], step }).ev.forEach((e) => { if (e.t < dur - 0.2 && e.t - last > 0.14) { out.push(e); last = e.t; } }); return out; };
  /* a reel scene made as one of the campaign's own things, saying the scene's line */
  const real = (doc, id) => (doc.library || []).some((x) => x.id === id && (x.kind === "cutout" || x.kind === "product")); // the stock or made photo already has its own scene
  function pieceOf(doc, sc) {
    if ((sc.visual || {}).type !== "piece") return null; const p = (doc.posts || [])[sc.visual.post]; if (!p) return null;
    return { id: `pc${sc.id}`, type: p.type, kind: p.kind, form: p.form, props: p.props, details: p.details, img: real(doc, p.img) ? p.img : null, focus: p.focus, title: sc.text, kicker: p.kicker, body: "", cta: "", logo: false, theme: "world" };
  }
  R.pieceOf = pieceOf;
  function pager(k) { const { ctx, W, H, u } = k, g = 16 * u, tw = k.n * g, y = H - 30 * u; ctx.save(); rr(ctx, W / 2 - tw / 2 - 16 * u, y - 15 * u, tw + 26 * u, 30 * u, 15 * u); ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fill(); for (let j = 0; j < k.n; j++) { ctx.fillStyle = j === k.i ? "#fff" : "rgba(255,255,255,.42)"; ctx.beginPath(); ctx.arc(W / 2 - tw / 2 + (j + 0.5) * g, y, (j === k.i ? 6 : 4) * u, 0, 7); ctx.fill(); } ctx.restore(); }

  // ================================================================== REEL, in the same world
  R.worldFont = (doc) => { const w = worldOf(doc), T = type(doc, w); return { head: T.head, hw: T.hw, body: T.body, bw: 700, caps: T.caps, tight: T.tight, lh: T.lh }; };
  function sceneKind(k, sc, i) { const v = (sc.visual || {}).type; if (v === "image" || v === "video") return "photo"; if (v === "product") return "product"; return sc.set || ["surface", "object", "burst", "strip"][(i + (k.w.seed || 0)) % 4]; }
  R.worldScene = function (c, sc, i, lt, dur, media) {
    const k = K(c.ctx, c.W, c.H, c.doc, { id: sc.id || i }, i, 1), { ctx, W, H, u } = k, kind = sceneKind(k, sc, i), p = lt / Math.max(dur, 0.1), pop = ease.back(clamp(lt / 0.45, 0, 1));
    const a = sc.visual && sc.visual.asset && (c.doc.library || []).find((x) => x.id === sc.visual.asset), el = a ? (a.video ? media.videos[a.id] : R.ready(a.url)) : null;
    if ((kind === "photo" || kind === "product") && el && (!a.video || el.readyState >= 2)) {
      const base = i % 2 ? k.main : k.second; bg(k, base); pattern(k, k.w.pattern === "none" ? "dots" : k.w.pattern, alpha(fg(base, k), 0.1), 0, 0, W, H, lt);
      const cut = !a.video && isCutout(el), b = { x: W * 0.08, y: H * 0.1, w: W * 0.84, h: H * 0.5 }, z = 1 + 0.07 * p; ctx.save(); ctx.translate(W / 2, b.y + b.h / 2); ctx.rotate((i % 2 ? 1 : -1) * 0.018 * (1 - 0.5 * p)); ctx.scale(0.86 + 0.14 * pop, 0.86 + 0.14 * pop); ctx.translate(-W / 2, -(b.y + b.h / 2));
      if (cut) { burst(k, W / 2, b.y + b.h / 2, W * 0.6, 18, alpha(k.accent, 0.5), lt * 0.2); contain(ctx, el, W / 2, b.y + b.h / 2 + Math.sin(lt * 2.2) * 8 * u, b.w, b.h, true, z); }
      else if (a.video) { shape(k, k.w.mask, b.x, b.y, b.w, b.h); ctx.clip(); const s = Math.max(b.w / el.videoWidth, b.h / el.videoHeight); ctx.drawImage(el, b.x + (b.w - el.videoWidth * s) / 2, b.y + (b.h - el.videoHeight * s) / 2, el.videoWidth * s, el.videoHeight * s); }
      else { k.img = el; k.cut = false; k.s.focus = { ...(sc.focus || {}), zoom: 1 }; ctx.fillStyle = "#FDFBF5"; if (["torn", "rect", "stamp"].includes(k.w.mask)) { ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 40 * u; ctx.fillRect(b.x - 20 * u, b.y - 20 * u, b.w + 40 * u, b.h + 40 * u); ctx.shadowColor = "transparent"; } ctx.save(); shape(k, k.w.mask, b.x, b.y, b.w, b.h); ctx.clip(); ctx.translate(W / 2, b.y + b.h / 2); ctx.scale(z, z); ctx.translate(-W / 2, -(b.y + b.h / 2)); photo(k, b, { mask: "rect" }); ctx.restore(); }
      ctx.restore(); if (k.w.surface !== "enamel" && !cut) tape(k, W * 0.5, b.y - 4 * u, 220 * u, 0.04); draw(k, i + 1, W * (i % 2 ? 0.14 : 0.87), b.y + b.h, 190 * u * pop, { color: k.accent, second: k.ink, rot: Math.sin(lt * 1.6) * 0.14 });
      return { fg: fg(base, k), em: em(base, k), box: { x: 70 * u, y: H * 0.65, w: W - 140 * u, h: H * 0.21 }, size: 112, karaoke: true };
    }
    if (kind === "object") { // the words are written on a thing from this world
      const base = k.main; bg(k, base); pattern(k, k.w.pattern === "none" ? "sun" : k.w.pattern, alpha(fg(base, k), 0.1), 0, 0, W, H, lt); const x = W * 0.07, y = H * 0.22, w = W * 0.86, h = H * 0.5, en = k.w.surface === "enamel" || k.w.object === "board", P = en ? k.ink : mix(k.paper, "#FFFFFF", 0.35); ctx.save(); ctx.translate(W / 2, y + h / 2); ctx.rotate((i % 2 ? 0.02 : -0.02) + Math.sin(lt * 1.2) * 0.006); ctx.translate(-W / 2, -(y + h / 2) + (1 - ease.out(clamp(lt / 0.5, 0, 1))) * H * 0.22);
      sheet(k, x, y, w, h, P, { surface: en ? "enamel" : k.w.surface === "lined" ? "lined" : "paper", r: en ? 18 * u : 0, torn: en ? 0 : 8 * u, sides: "b" }); if (en) { ctx.strokeStyle = fg(P, k); ctx.lineWidth = 6 * u; rr(ctx, x + 26 * u, y + 26 * u, w - 52 * u, h - 52 * u, 10 * u); ctx.stroke(); } else tape(k, W / 2, y + 4 * u, 230 * u, -0.03); draw(k, i, x + w - 130 * u, y + h - 120 * u, 160 * u * pop, { color: en ? k.accent : contrast(k.main, P) > 1.6 ? k.main : k.ink, rot: 0.1 }); ctx.restore();
      return { fg: fg(P, k), em: em(P, k), box: { x: x + 80 * u, y: y + 80 * u, w: w - 160 * u, h: h - 250 * u }, size: 132, karaoke: true };
    }
    if (kind === "burst") { const base = k.accent; bg(k, base); burst(k, W / 2, H * 0.5, H, 20, alpha(mix(base, k.paper, 0.35), 0.55), lt * 0.16); draw(k, i + 2, W / 2, H * 0.22, W * 0.46 * (0.7 + 0.3 * pop), { color: contrast(k.main, base) > 1.4 ? k.main : k.ink, second: k.ink, rot: Math.sin(lt * 1.5) * 0.08, dots: alpha(k.ink, 0.3) }); return { fg: fg(base, k), em: em(base, k), box: { x: 70 * u, y: H * 0.38, w: W - 140 * u, h: H * 0.42 }, size: 158, karaoke: true }; }
    if (kind === "strip") { const base = k.ink; bg(k, base); pattern(k, "scatter", alpha(fg(base, k), 0.07), 0, 0, W, H, lt); draw(k, i, W * 0.78, H * 0.82, W * 0.7, { color: alpha(k.main, 0.9), rot: -0.2 + lt * 0.03, dots: alpha(k.ink, 0.4) }); return { fg: fg(base, k), em: em(base, k), plate: [k.paper, fg(k.paper, k), k.accent], box: { x: 70 * u, y: H * 0.2, w: W - 140 * u, h: H * 0.42 }, size: 138, karaoke: false }; }
    const base = k.paper; bg(k, base); draw(k, i, W * (i % 2 ? 0.2 : 0.8), H * 0.78, W * 0.86, { color: contrast(k.main, base) > 1.4 ? k.main : k.ink, second: contrast(k.accent, base) > 1.3 ? k.accent : null, rot: (i % 2 ? 0.14 : -0.14) + Math.sin(lt) * 0.03, dots: alpha(k.ink, 0.26), shift: 14 * u }); return { fg: fg(base, k), em: em(base, k), box: { x: 70 * u, y: H * 0.14, w: W - 140 * u, h: H * 0.42 }, size: 154, karaoke: true };
  };
  R.worldEnd = function (ctx, W, H, doc, lt) {
    const k = K(ctx, W, H, doc, { id: "end" }, 0, 1), { u } = k, base = k.main, f = fg(base, k), p1 = ease.back(clamp(lt / 0.5, 0, 1)), p2 = ease.out(clamp((lt - 0.25) / 0.5, 0, 1)), p3 = ease.back(clamp((lt - 0.7) / 0.45, 0, 1)); bg(k, base); burst(k, W / 2, H * 0.36, H, 22, alpha(mix(base, k.paper, 0.4), 0.4), lt * 0.1); const cy = H * 0.3, r = W * 0.27 * (0.6 + 0.4 * p1);
    ctx.fillStyle = k.paper; ctx.beginPath(); ctx.arc(W / 2, cy, r, 0, 7); ctx.fill(); ctx.strokeStyle = k.ink; ctx.lineWidth = 8 * u; ctx.stroke(); ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.arc(W / 2, cy, r - 20 * u, 0, 7); ctx.stroke(); if (k.logo) contain(ctx, k.logo, W / 2, cy, r * 1.35, r * 0.9); else { draw(k, 0, W / 2, cy - r * 0.2, r * 0.9, { color: contrast(k.main, k.paper) > 1.8 ? k.main : k.ink, second: k.accent }); fit(ctx, k.brand, { x: W / 2 - r * 0.8, y: cy + r * 0.26, w: r * 1.6, h: r * 0.42, family: k.T.head, weight: k.T.hw, caps: k.T.caps, size: 84 * u, min: 26 * u, lh: 1, color: fg(k.paper, k), align: "center", valign: "middle", maxLines: 1 }); }
    ctx.save(); ctx.globalAlpha = p2; ctx.translate(0, (1 - p2) * 50 * u); const t = D(k, doc.reel.end.line || "", { x: 80 * u, y: H * 0.5, w: W - 160 * u, h: H * 0.24 }, { bg: base, align: "center", valign: "middle", size: 138 * u }); ctx.restore(); if (doc.reel.end.cta) { ctx.save(); ctx.translate(W / 2, t.bottom + 90 * u); ctx.scale(p3, p3); ctx.translate(-W / 2, -(t.bottom + 90 * u)); cta(k, doc.reel.end.cta, W / 2, t.bottom + 55 * u, contrast(k.accent, base) > 1.4 ? k.accent : k.ink, "center"); ctx.restore(); } ctx.save(); ctx.globalAlpha = p2; Lb(k, k.handle, 0, H - 150 * u, W, { align: "center", bg: base, size: 28 }); ctx.restore();
  };
  /* transitions that belong to the world */
  R.worldTransition = function (ctx, W, H, A, B, p, name, doc) {
    const w = worldOf(doc), u = W / 1080;
    if (name === "tear") { ctx.drawImage(A, 0, 0); const r = rng(w.name); ctx.save(); ctx.beginPath(); const x = p * (W + 120 * u) - 60 * u; ctx.moveTo(0, 0); for (let y = 0; y <= H; y += 34 * u) ctx.lineTo(x + (r() - 0.5) * 46 * u, y); ctx.lineTo(0, H); ctx.closePath(); ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 50 * u; ctx.fillStyle = "#FDFBF5"; ctx.lineWidth = 26 * u; ctx.strokeStyle = "#FDFBF5"; ctx.stroke(); ctx.shadowColor = "transparent"; ctx.clip(); ctx.drawImage(B, 0, 0); ctx.restore(); }
    else if (name === "page") { ctx.drawImage(B, 0, 0); ctx.save(); ctx.translate(0, H / 2); const s = Math.cos(p * Math.PI / 2); ctx.transform(Math.max(0.001, s), -0.1 * p, 0, 1, 0, 0); ctx.drawImage(A, 0, -H / 2); ctx.fillStyle = `rgba(0,0,0,${0.4 * p})`; ctx.fillRect(0, -H / 2, W, H); ctx.restore(); }
    else if (name === "iris") { ctx.drawImage(A, 0, 0); ctx.save(); ctx.beginPath(); ctx.arc(W / 2, H * 0.46, p * Math.hypot(W, H) * 0.62, 0, 7); ctx.clip(); ctx.drawImage(B, 0, 0); ctx.restore(); ctx.strokeStyle = w.pal.accent; ctx.lineWidth = 30 * u * (1 - p); ctx.beginPath(); ctx.arc(W / 2, H * 0.46, p * Math.hypot(W, H) * 0.62, 0, 7); ctx.stroke(); }
    else if (name === "blinds") { ctx.drawImage(A, 0, 0); const n = 9, h = H / n; for (let i = 0; i < n; i++) { const q = clamp(p * 1.7 - i * 0.08, 0, 1); ctx.save(); ctx.beginPath(); ctx.rect(0, i * h, W, h * q); ctx.clip(); ctx.drawImage(B, 0, 0); ctx.restore(); } }
    else if (name === "stamp") { const s = p < 0.5 ? 1 : 1 + (1 - ease.out((p - 0.5) * 2)) * 0.22; ctx.drawImage(p < 0.5 ? A : B, 0, 0); if (p >= 0.5) { ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.drawImage(B, -W / 2, -H / 2); ctx.restore(); } if (p > 0.42 && p < 0.58) { ctx.fillStyle = alpha(w.pal.ink, 0.22); ctx.fillRect(0, 0, W, H); } }
    else if (name === "shift") { ctx.drawImage(A, -p * W, 0); ctx.drawImage(B, (1 - p) * W, 0); ctx.save(); ctx.globalCompositeOperation = "multiply"; ctx.globalAlpha = 0.55 * Math.sin(p * Math.PI); ctx.fillStyle = w.pal.accent; ctx.fillRect((1 - p) * W - 70 * u, 0, 70 * u, H); ctx.restore(); }
    else return false;
    return true;
  };
  R.worldTransitions = ["tear", "page", "iris", "blinds", "stamp", "shift"];
})();
