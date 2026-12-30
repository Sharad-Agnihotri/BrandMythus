/* BrandMythus render engine - ONE canvas renderer for carousel slides and reel frames, so the preview is exactly
   what gets exported (PNG / ZIP / MP4). Themes are art direction, not templates: each one composes the same
   copy differently around the brand's real product, photo and logo. */
(function () {
  const R = {};

  // ------------------------------------------------------------------ type
  R.FONTS = {
    loud:      { name: "Loud",      head: "'Archivo Black'",       hw: 400, body: "Poppins",               bw: 500, caps: false, tight: -0.01 },
    editorial: { name: "Editorial", head: "'Instrument Serif'",    hw: 400, body: "Poppins",               bw: 400, caps: false, tight: -0.01 },
    condensed: { name: "Condensed", head: "Anton",                 hw: 400, body: "'DM Sans'",             bw: 500, caps: true,  tight: 0.005 },
    elegant:   { name: "Elegant",   head: "'Playfair Display'",    hw: 900, body: "'DM Sans'",             bw: 400, caps: false, tight: -0.015 },
    tech:      { name: "Tech",      head: "'Space Grotesk'",       hw: 700, body: "'Space Grotesk'",       bw: 500, caps: false, tight: -0.03 },
    quirky:    { name: "Quirky",    head: "Syne",                  hw: 800, body: "'DM Sans'",             bw: 500, caps: false, tight: -0.02 },
    hand:      { name: "Handmade",  head: "Caveat",                hw: 700, body: "Poppins",               bw: 400, caps: false, tight: 0 },
    grotesk:   { name: "Grotesk",   head: "'Bricolage Grotesque'", hw: 800, body: "'Bricolage Grotesque'", bw: 400, caps: false, tight: -0.03 },
  };
  const FALLBACK = ", 'Noto Sans Devanagari', 'Noto Sans Tamil', 'Noto Sans Bengali', sans-serif";
  R.loadFonts = function (key) {
    const f = R.FONTS[key] || R.FONTS.loud;
    return Promise.all([
      document.fonts.load(`${f.hw} 80px ${f.head}`), document.fonts.load(`${f.bw} 40px ${f.body}`),
      document.fonts.load(`700 40px ${f.body}`), document.fonts.load(`400 40px 'Noto Sans Devanagari'`),
    ]).catch(() => {});
  };

  // ------------------------------------------------------------------ colour
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function rgb(h) { h = (h || "#888").replace("#", ""); if (h.length === 3) h = h.split("").map((x) => x + x).join(""); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function hex(c) { return "#" + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join(""); }
  function lum(h) { const c = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function contrast(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function mix(a, b, t) { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); }
  function alpha(h, a) { const c = rgb(h); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }
  function ink(bg) { return lum(bg) > 0.42 ? "#121110" : "#F7F3EC"; }
  function accentOn(bg, P, D, L) { // the most legible brand colour on a background
    return [P, D, L, mix(P, ink(bg), 0.5)].sort((a, b) => contrast(b, bg) - contrast(a, bg)).find((c) => contrast(c, bg) > 2.6 && c !== ink(bg)) || ink(bg);
  }
  R.color = { rgb, hex, lum, mix, alpha, ink, contrast, accentOn };

  // ------------------------------------------------------------------ images
  const IMG = new Map();
  R.image = function (url) {
    if (!url) return Promise.resolve(null);
    if (IMG.has(url)) return IMG.get(url).p;
    const img = new Image();
    const rec = { img, ok: false };
    rec.p = new Promise((res) => { img.onload = () => { rec.ok = true; res(img); }; img.onerror = () => res(null); });
    img.src = url;
    IMG.set(url, rec);
    return rec.p;
  };
  R.ready = (url) => { const r = url && IMG.get(url); return r && r.ok ? r.img : null; };

  let noise = null;
  function grainLayer() {
    if (noise) return noise;
    noise = document.createElement("canvas"); noise.width = noise.height = 220;
    const g = noise.getContext("2d"), d = g.createImageData(220, 220);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    return noise;
  }

  // ------------------------------------------------------------------ drawing helpers
  function rr(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
  function arch(ctx, x, y, w, h) { ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x, y + w / 2); ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); ctx.lineTo(x + w, y + h); ctx.closePath(); }
  function cover(ctx, img, x, y, w, h, f) {
    f = f || {}; const z = f.zoom || 1;
    const s = Math.max(w / img.width, h / img.height) * z, dw = img.width * s, dh = img.height * s;
    ctx.drawImage(img, x + (w - dw) * (f.x ?? 0.5), y + (h - dh) * (f.y ?? 0.45), dw, dh);
  }
  function contain(ctx, img, cx, cy, mw, mh, shadow, zoom) {
    const s = Math.min(mw / img.width, mh / img.height) * (zoom || 1), w = img.width * s, h = img.height * s;
    if (shadow) { ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.38)"; ctx.shadowBlur = mw * 0.09; ctx.shadowOffsetY = mh * 0.05; }
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
    if (shadow) ctx.restore();
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }
  function isCutout(img) { // transparent PNG (our cut-outs / logos)
    if (!img) return false;
    if (img._cut !== undefined) return img._cut;
    try {
      const c = document.createElement("canvas"); c.width = c.height = 24; const g = c.getContext("2d");
      g.drawImage(img, 0, 0, 24, 24); const d = g.getImageData(0, 0, 24, 24).data;
      let clear = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 40) clear++;
      img._cut = clear > 40;
    } catch (e) { img._cut = false; }
    return img._cut;
  }

  // text: *word* = highlighted, \n = line break
  // a token glued to the previous one ("*Har record*," -> the comma) never gets a space or a line break before it
  function tokens(str, caps) {
    const out = []; let em = false;
    String(str || "").replace(/\r/g, "").split("\n").forEach((line, li) => {
      if (li) out.push({ br: true });
      let spaced = true, inLine = false;
      line.split(/(\*)/).forEach((part) => {
        if (part === "*") { em = !em; return; }
        if (!part) return;
        part.split(/(\s+)/).forEach((w, k) => {
          if (!w || /^\s+$/.test(w)) return;
          const glue = k === 0 && !/^\s/.test(part) && !spaced && inLine;
          out.push({ t: caps ? w.toUpperCase() : w, em, glue });
          inLine = true;
        });
        spaced = /\s$/.test(part);
      });
    });
    return out;
  }
  function wrap(ctx, toks, maxW, fontFor) {
    const base = ctx.font, sp = ctx.measureText(" ").width;
    const lines = [{ toks: [], w: 0 }];
    for (const t of toks) {
      if (t.br) { lines.push({ toks: [], w: 0 }); continue; }
      if (fontFor) ctx.font = fontFor(t);
      t.w = ctx.measureText(t.t).width;
      const line = lines[lines.length - 1], gap = line.toks.length && !t.glue ? sp : 0;
      if (line.toks.length && !t.glue && line.w + gap + t.w > maxW) lines.push({ toks: [t], w: t.w });
      else { line.toks.push(t); line.w += gap + t.w; }
    }
    ctx.font = base;
    lines.sp = sp;
    return lines;
  }
  const joinT = (toks) => toks.map((t, i) => (i && !t.glue ? " " : "") + t.t).join("");
  /* a designer's mark on the key word: a hand-drawn underline, a loop around it, or a swash of highlight behind it */
  function deco(ctx, kind, x, y, w, lh, size, color, seed) {
    const r = (n) => Math.sin((seed + 1) * 12.9898 + n * 78.233) * 0.5, base = y + lh * 0.9;
    ctx.save(); ctx.strokeStyle = color; ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (kind === "underline") { ctx.lineWidth = Math.max(2, size * 0.06); ctx.beginPath(); ctx.moveTo(x - size * 0.04, base + r(1) * size * 0.06); ctx.bezierCurveTo(x + w * 0.3, base + size * (0.05 + r(2) * 0.05), x + w * 0.7, base - size * 0.04, x + w + size * 0.06, base + r(3) * size * 0.05); ctx.stroke(); }
    else if (kind === "circle") { ctx.lineWidth = Math.max(2, size * 0.04); const cx = x + w / 2, cy = y + lh * 0.52, rx = w / 2 + size * 0.22, ry = lh * 0.5; ctx.beginPath(); for (let a = -0.3; a <= Math.PI * 2.15; a += 0.08) { const q = 1 + r(a) * 0.05; const px = cx + Math.cos(a) * rx * q, py = cy + Math.sin(a) * ry * q; a === -0.3 ? ctx.moveTo(px, py) : ctx.lineTo(px, py); } ctx.stroke(); }
    else if (kind === "swash") { ctx.globalAlpha = 0.55; ctx.lineWidth = lh * 0.42; ctx.beginPath(); ctx.moveTo(x - size * 0.06, y + lh * 0.62); ctx.quadraticCurveTo(x + w / 2, y + lh * (0.5 + r(4) * 0.1), x + w + size * 0.06, y + lh * 0.58); ctx.stroke(); }
    ctx.restore();
  }
  /* Fits text into a box: shrinks until it fits. o = {x,y,w,h,family,weight,size,min,lh,color,em,emItalic,align,valign,caps,track,draw} */
  function fit(ctx, str, o) {
    const toks = tokens(str, o.caps);
    if (o.indic !== false && /[\u0900-\u0DFF]/.test(str)) o = { ...o, lh: Math.max(o.lh || 1.1, 1.3) };  // marks above and below the line need the room
    let size = o.size, lines, height;
    const font = (s) => `${o.emItalicAll ? "italic " : ""}${o.weight || 400} ${s}px ${o.family}${FALLBACK}`;
    const fontFor = (t) => t.em && o.emFamily ? `${o.emItalic ? "italic " : ""}${o.emWeight || o.weight || 400} ${size}px ${o.emFamily}${FALLBACK}` // a second face for the key words
      : (t.em && o.emItalic && !o.emItalicAll ? "italic " : "") + font(size);
    for (let k = 0; k < 40; k++) {
      ctx.font = font(size);
      ctx.letterSpacing = `${(o.track || 0) * size}px`;
      lines = wrap(ctx, toks, o.w, fontFor);
      height = lines.length * size * (o.lh || 1.1);
      const widest = Math.max(0, ...lines.map((l) => l.w));
      if ((height <= o.h && widest <= o.w * 1.001 && (!o.maxLines || lines.length <= o.maxLines)) || size <= (o.min || 12)) break;
      size = Math.max(o.min || 12, size * 0.93);
    }
    const lh = size * (o.lh || 1.1);
    let y = o.y + (o.valign === "bottom" ? o.h - height : o.valign === "middle" ? (o.h - height) / 2 : 0);
    const top = y;
    if (o.draw !== false) {
      ctx.textBaseline = "alphabetic";
      const sp = lines.sp;
      for (const l of lines) {
        let x = o.x + (o.align === "center" ? (o.w - l.w) / 2 : o.align === "right" ? o.w - l.w : 0);
        l.toks.forEach((t, j) => {
          if (j && !t.glue) x += sp;
          if (t.em && o.emBox) { ctx.fillStyle = o.emBox; rr(ctx, x - size * 0.08, y + lh * 0.08, t.w + size * 0.16, lh * 0.92, size * 0.12); ctx.fill(); }
          ctx.font = fontFor(t);
          ctx.fillStyle = t.em && o.em ? o.em : o.color;
          if (t.em && o.emDeco === "swash") { deco(ctx, "swash", x, y, t.w, lh, size, o.emDecoColor || o.em || o.color, j); ctx.fillStyle = o.color; }
          if (t.em && o.emDeco === "outline") { ctx.save(); ctx.strokeStyle = o.em || o.color; ctx.lineWidth = Math.max(1.5, size * 0.03); ctx.strokeText(t.t, x, y + lh * 0.8); ctx.restore(); }
          else ctx.fillText(t.t, x, y + lh * 0.8);
          if (t.em && o.emDeco && o.emDeco !== "outline" && o.emDeco !== "swash") deco(ctx, o.emDeco, x, y, t.w, lh, size, o.emDecoColor || o.em || o.color, j);
          x += t.w;
        });
        y += lh;
      }
      ctx.letterSpacing = "0px";
    }
    return { top, height, bottom: top + height, size, lines: lines.length, wide: Math.max(0, ...lines.map((l) => l.w)), least: Math.min(...lines.map((l) => l.w)) / Math.max(1, ...lines.map((l) => l.w)), last: lines[lines.length - 1].w / Math.max(1, ...lines.map((l) => l.w)) };
  }
  R.fit = fit;

  // ------------------------------------------------------------------ shared blocks
  function C(ctx, W, H, doc, slide, i, n) { // context passed to themes
    if (slide && slide.single) { i = 0; n = 1; } // a standalone post: no page numbers, no "swipe"
    const [P, D, L] = doc.look.palette;
    const theme = R.THEMES[(slide && slide.theme) || doc.look.theme] || R.THEMES.bold;
    const F = R.FONTS[doc.look.fonts === "auto" || !doc.look.fonts ? theme.fonts : doc.look.fonts] || R.FONTS.loud;
    const lib = doc.library || [];
    const asset = slide && slide.img ? lib.find((a) => a.id === slide.img) : null;
    const img = asset ? R.ready(asset.url) : null;
    return { ctx, W, H, u: W / 1080, P, D, L, F, s: slide || {}, i, n, img, cut: isCutout(img), doc,
             logo: R.ready(doc.brand.logo), brand: doc.brand.name, handle: doc.brand.handle, hit: null };
  }
  function kicker(c, text, x, y, w, color, align) {
    if (!text) return 0;
    return fit(c.ctx, text.toUpperCase().replace(/\*/g, ""), { x, y, w, h: 60 * c.u, family: c.F.body, weight: 600, size: 26 * c.u, min: 18 * c.u, lh: 1.2, color, align, track: 0.14, maxLines: 1 }).height;
  }
  function title(c, text, box, o) {
    return fit(c.ctx, text, Object.assign({ family: c.F.head, weight: c.F.hw, caps: c.F.caps, lh: c.F.head.includes("Caveat") ? 0.95 : c.F.caps ? 1.0 : 1.04, track: c.F.tight, min: 34 * c.u }, box, o));
  }
  function body(c, text, box, o) {
    if (!text) return { height: 0, bottom: box.y };
    return fit(c.ctx, text, Object.assign({ family: c.F.body, weight: c.F.bw, size: 36 * c.u, min: 22 * c.u, lh: 1.38 }, box, o));
  }
  function counter(c, x, y, color, align) {
    if (c.s.single) return; // a single post has no "01 / 07"
    const ctx = c.ctx; ctx.font = `600 ${24 * c.u}px ${c.F.body}`; ctx.fillStyle = color; ctx.textAlign = align || "right"; ctx.letterSpacing = `${3 * c.u}px`;
    ctx.fillText(`${String(c.i + 1).padStart(2, "0")} / ${String(c.n).padStart(2, "0")}`, x, y); ctx.textAlign = "left"; ctx.letterSpacing = "0px";
  }
  function swipe(c, x, y, color) {
    if (c.i >= c.n - 1 || c.s.single) return;
    const ctx = c.ctx; ctx.font = `600 ${24 * c.u}px ${c.F.body}`; ctx.fillStyle = color; ctx.textAlign = "right"; ctx.letterSpacing = `${3 * c.u}px`;
    ctx.fillText("SWIPE", x - 70 * c.u, y); ctx.letterSpacing = "0px"; ctx.textAlign = "left";
    ctx.strokeStyle = color; ctx.lineWidth = 3 * c.u; ctx.beginPath(); ctx.moveTo(x - 56 * c.u, y - 8 * c.u); ctx.lineTo(x, y - 8 * c.u);
    ctx.moveTo(x - 14 * c.u, y - 20 * c.u); ctx.lineTo(x, y - 8 * c.u); ctx.lineTo(x - 14 * c.u, y + 4 * c.u); ctx.stroke();
  }
  function mark(c, x, y, h, color, align) { // the brand's logo, or a wordmark
    if (c.s.logo === false) return;
    const ctx = c.ctx;
    if (c.logo) {
      const s = h / c.logo.height, w = Math.min(c.logo.width * s, h * 4.2), hh = c.logo.height * (w / c.logo.width);
      ctx.drawImage(c.logo, align === "right" ? x - w : align === "center" ? x - w / 2 : x, y + (h - hh) / 2, w, hh);
      return;
    }
    ctx.font = `${c.F.hw} ${h * 0.82}px ${c.F.head}${FALLBACK}`; ctx.fillStyle = color; ctx.textAlign = align || "left";
    ctx.fillText(c.brand, x, y + h * 0.8); ctx.textAlign = "left";
  }
  function button(c, text, x, y, bg, fg, size, align) {
    const ctx = c.ctx; size = size || 34 * c.u; ctx.font = `700 ${size}px ${c.F.body}${FALLBACK}`;
    const w = ctx.measureText(text).width + size * 2.2, h = size * 2.3;
    const bx = align === "center" ? x - w / 2 : x;
    ctx.fillStyle = bg; rr(ctx, bx, y, w, h, h / 2); ctx.fill();
    ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.fillText(text, bx + w / 2, y + h * 0.64); ctx.textAlign = "left";
    return h;
  }
  /* the picture in a slide: the cut-out product floats, photos are framed. Records the hit box for dragging. */
  function picture(c, box, o) {
    o = o || {}; const ctx = c.ctx, img = c.img; if (!img) return null;
    const f = c.s.focus || {};
    if (c.cut && !o.forceCover) {
      const r = contain(ctx, img, box.x + box.w / 2, box.y + box.h / 2, box.w, box.h, o.shadow !== false, f.zoom);
      c.hit = box; return r;
    }
    ctx.save();
    if (o.tilt) { ctx.translate(box.x + box.w / 2, box.y + box.h / 2); ctx.rotate(o.tilt); ctx.translate(-(box.x + box.w / 2), -(box.y + box.h / 2)); }
    if (o.frame) { ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.3)"; ctx.shadowBlur = 40 * c.u; ctx.shadowOffsetY = 18 * c.u; ctx.fillStyle = o.frame; rr(ctx, box.x - o.pad, box.y - o.pad, box.w + o.pad * 2, box.h + o.pad * 2, (o.radius || 0) + o.pad); ctx.fill(); ctx.restore(); }
    if (o.arch) arch(ctx, box.x, box.y, box.w, box.h); else if (o.circle) { ctx.beginPath(); ctx.arc(box.x + box.w / 2, box.y + box.h / 2, Math.min(box.w, box.h) / 2, 0, Math.PI * 2); } else rr(ctx, box.x, box.y, box.w, box.h, o.radius || 0);
    ctx.clip();
    cover(ctx, img, box.x, box.y, box.w, box.h, f);
    ctx.restore();
    c.hit = box; return box;
  }
  function bubbles(c, text, box, o) { // "Name: line" conversation
    const ctx = c.ctx, u = c.u;
    const lines = String(text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^([^:]{1,18}):\s*(.+)$/); const who = m ? m[1].trim() : ""; const t = m ? m[2] : l;
      const mine = /^(you|me|main|mai|hum|i)$/i.test(who) || who.toLowerCase() === String(c.brand).toLowerCase();
      return { who, t, mine };
    });
    let y = box.y; const maxW = box.w * 0.78, size = (o.size || 38) * u, pad = size * 0.7;
    for (const l of lines) {
      ctx.font = `${c.F.bw} ${size}px ${c.F.body}${FALLBACK}`;
      const ls = wrap(ctx, tokens(l.t), maxW - pad * 2);
      const w = Math.max(...ls.map((x) => x.w)) + pad * 2.1, h = ls.length * size * 1.3 + pad * 1.3;
      if (y + h > box.y + box.h) break;
      const x = l.mine ? box.x + box.w - w : box.x;
      ctx.fillStyle = l.mine ? o.mine : o.theirs; rr(ctx, x, y, w, h, size * 0.9); ctx.fill();
      ctx.fillStyle = l.mine ? o.mineInk : o.theirsInk;
      ls.forEach((ln, k) => ctx.fillText(joinT(ln.toks), x + pad, y + pad * 0.65 + size * (1.0 + k * 1.3)));
      y += h + size * 0.55;
    }
    return y;
  }
  function grain(c, a) { const ctx = c.ctx; ctx.save(); ctx.globalAlpha = a || 0.05; ctx.globalCompositeOperation = "overlay"; ctx.fillStyle = ctx.createPattern(grainLayer(), "repeat"); ctx.fillRect(0, 0, c.W, c.H); ctx.restore(); }

  // ------------------------------------------------------------------ themes
  R.THEMES = {};

  // 1. BOLD - brand colour slab, giant type, the product breaking out of the frame
  R.THEMES.bold = { name: "Bold", fonts: "loud", note: "Loud brand colour, giant type", draw(c) {
    const { ctx, W, H, u, s } = c, cta = s.kind === "cta";
    const bg = cta ? c.D : c.P, fg = ink(bg), em = accentOn(bg, cta ? c.P : c.D, c.L, c.P);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = alpha(fg, 0.07); ctx.beginPath(); ctx.arc(W * 0.92, H * 0.1, W * 0.42, 0, 7); ctx.fill();
    mark(c, 80 * u, 64 * u, 56 * u, fg); counter(c, W - 80 * u, 104 * u, alpha(fg, 0.7));
    const hasImg = !!c.img, M = 80 * u;
    let top = 200 * u;
    if (s.kind !== "cover" && !cta && !s.single) { // big outline index (carousels only)
      ctx.font = `${c.F.hw} ${230 * u}px ${c.F.head}`; ctx.strokeStyle = alpha(fg, 0.28); ctx.lineWidth = 3 * u;
      ctx.strokeText(String(c.i).padStart(2, "0"), M - 6 * u, top + 180 * u); top += 230 * u;
    }
    top += kicker(c, s.kicker, M, top, W - 2 * M, alpha(fg, 0.75)) + (s.kicker ? 18 * u : 0);
    const textH = hasImg ? H * (s.kind === "cover" ? 0.36 : 0.28) : H * 0.5;
    if (s.kind === "chat") {
      const y = bubbles(c, s.title + "\n" + (s.body || ""), { x: M, y: top, w: W - 2 * M, h: H - top - 200 * u }, { theirs: alpha(fg, 0.12), theirsInk: fg, mine: c.D === bg ? c.L : c.D, mineInk: ink(c.D === bg ? c.L : c.D) });
      swipe(c, W - M, H - 70 * u, fg); return;
    }
    // no picture: a type poster - the headline sits big at the bottom, the space above is the design
    const poster = !hasImg && !cta;
    const bodyH = s.body ? 190 * u : 0;
    const t = title(c, s.title, poster
      ? { x: M, y: top, w: W - 2 * M, h: H - top - 170 * u - bodyH, size: (s.kind === "stat" ? 230 : 170) * u, color: fg, em, valign: "bottom" }
      : { x: M, y: top, w: W - 2 * M, h: textH, size: (s.kind === "cover" ? 150 : s.kind === "stat" ? 190 : 110) * u, color: fg, em });
    const b = body(c, s.body, { x: M, y: t.bottom + 28 * u, w: W * (hasImg ? 0.72 : 0.8) - M, h: 190 * u, color: alpha(fg, 0.86) });
    if (cta) {
      button(c, (c.s.cta || (c.doc.reel && c.doc.reel.end && c.doc.reel.end.cta)) || "Link in bio", M, Math.max(b.bottom, t.bottom) + 50 * u, c.P, ink(c.P));
      ctx.font = `600 ${30 * u}px ${c.F.body}`; ctx.fillStyle = alpha(fg, 0.6); ctx.fillText(c.handle, M, H - 80 * u);
    }
    if (hasImg) {
      const y0 = Math.max(b.bottom, t.bottom) + 50 * u, h = H - y0 - (c.cut ? 40 * u : 150 * u);
      if (c.cut) picture(c, { x: W * 0.12, y: y0, w: W * 0.82, h: h + 30 * u });
      else picture(c, { x: M + 20 * u, y: y0, w: W - 2 * M - 40 * u, h }, { radius: 26 * u, tilt: (c.i % 2 ? 1 : -1) * 0.035, frame: "#FFFFFF", pad: 12 * u });
    }
    swipe(c, W - M, H - 70 * u, fg); grain(c, 0.05);
  } };

  // 2. EDITORIAL - magazine page: paper, serif, an arched photo, hairlines
  R.THEMES.editorial = { name: "Editorial", fonts: "editorial", note: "Paper, serif, magazine calm", draw(c) {
    const { ctx, W, H, u, s } = c, M = 84 * u;
    const paper = lum(c.L) > 0.6 ? mix(c.L, "#F2ECE2", 0.55) : "#F1EBE1", fg = lum(c.D) < 0.2 ? c.D : "#1C1A17", em = accentOn(paper, c.P, c.D, c.L);
    ctx.fillStyle = paper; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = alpha(fg, 0.85); ctx.fillRect(M, 118 * u, W - 2 * M, 2 * u); ctx.fillRect(M, H - 118 * u, W - 2 * M, 1.5 * u);
    mark(c, M, 52 * u, 50 * u, fg);
    ctx.font = `italic 400 ${34 * u}px 'Instrument Serif'`; ctx.fillStyle = fg; ctx.textAlign = "right"; ctx.fillText(c.s.single ? "" : `No. ${String(c.i + 1).padStart(2, "0")}`, W - M, 94 * u); ctx.textAlign = "left";
    let y = 160 * u;
    if (c.img) {
      const big = s.kind === "cover" || s.kind === "product";
      const w = big ? W - 2 * M : W * 0.5, h = big ? H * 0.46 : H * 0.42, x = big ? M : W - M - w;
      if (c.cut) { ctx.fillStyle = mix(paper, c.P, 0.16); arch(ctx, x + w * 0.12, y, w * 0.76, h); ctx.fill(); picture(c, { x, y: y + h * 0.08, w, h: h * 0.9 }); }
      else picture(c, { x, y, w, h }, { arch: true });
      if (!big) { kicker(c, s.kicker, M, y + 10 * u, W - w - 2 * M - 40 * u, em); const t = title(c, s.title, { x: M, y: y + 70 * u, w: W - w - 2 * M - 40 * u, h: h - 70 * u, size: 92 * u, color: fg, em, emItalic: true }); y += h + 40 * u;
        const bb = body(c, s.body, { x: M, y, w: W - 2 * M, h: H - 300 * u - y, color: alpha(fg, 0.8), size: 36 * u });
        if (s.kind === "cta") button(c, (c.s.cta || (c.doc.reel && c.doc.reel.end.cta)) || "Link in bio", M, Math.max(bb.bottom, y) + 36 * u, fg, paper, 30 * u);
        swipeE(); return; }
      y += h + 44 * u;
    } else y += 100 * u;
    const ky = kicker(c, s.kicker, M, y, W - 2 * M, em, "center"); y += ky + 14 * u;
    if (s.kind === "chat") { bubbles(c, s.title + "\n" + (s.body || ""), { x: M, y, w: W - 2 * M, h: H - 160 * u - y }, { theirs: "#FFFFFF", theirsInk: fg, mine: fg, mineInk: paper }); swipeE(); return; }
    if (s.kind === "quote" && !/^["“'‘]/.test(s.title.replace(/\*/g, ""))) { ctx.font = `400 ${220 * u}px 'Instrument Serif'`; ctx.fillStyle = em; ctx.textAlign = "center"; ctx.fillText("“", W / 2, y + 190 * u); ctx.textAlign = "left"; y += 150 * u; }
    const t = title(c, s.title, { x: M, y, w: W - 2 * M, h: (H - 150 * u - y) * 0.68, size: (s.kind === "stat" ? 200 : c.img ? 96 : 132) * u, color: fg, em, emItalic: true, align: "center" });
    body(c, s.body, { x: M + 40 * u, y: t.bottom + 26 * u, w: W - 2 * M - 80 * u, h: H - 150 * u - t.bottom - 26 * u, color: alpha(fg, 0.78), align: "center" });
    if (s.kind === "cta") button(c, (c.s.cta || (c.doc.reel && c.doc.reel.end.cta)) || "Link in bio", W / 2, H - 260 * u, fg, paper, 30 * u, "center");
    swipeE();
    function swipeE() { ctx.font = `italic 400 ${32 * u}px 'Instrument Serif'`; ctx.fillStyle = alpha(fg, 0.7); ctx.fillText(c.i < c.n - 1 ? "turn the page →" : c.handle, M, H - 70 * u); grain(c, 0.06); }
  } };

  // 3. NOIR - dark stage, spotlight, the product as a jewel
  R.THEMES.noir = { name: "Noir", fonts: "elegant", note: "Dark stage, spotlight on the product", draw(c) {
    const { ctx, W, H, u, s } = c, M = 80 * u;
    const bg = mix(lum(c.D) < 0.15 ? c.D : "#111", "#000", 0.35), fg = "#EFEBE4", em = lum(c.P) > 0.08 ? c.P : mix(c.P, "#fff", 0.4);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H * 0.4, 10, W / 2, H * 0.4, W * 0.75); g.addColorStop(0, alpha(c.P, 0.42)); g.addColorStop(1, alpha(c.P, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = alpha(fg, 0.2); ctx.lineWidth = 1.5 * u; ctx.strokeRect(40 * u, 40 * u, W - 80 * u, H - 80 * u);
    mark(c, W / 2, 80 * u, 46 * u, fg, "center");
    let y = 170 * u;
    if (c.img) {
      const h = H * (s.kind === "cover" || s.kind === "product" ? 0.46 : 0.36);
      if (c.cut) {
        const r = picture(c, { x: W * 0.14, y, w: W * 0.72, h });
        if (r) { ctx.save(); ctx.globalAlpha = 0.16; ctx.translate(0, (r.y + r.h) * 2); ctx.scale(1, -1); ctx.drawImage(c.img, r.x, r.y, r.w, r.h); ctx.restore();
          const fade = ctx.createLinearGradient(0, r.y + r.h, 0, r.y + r.h * 1.4); fade.addColorStop(0, alpha(bg, 0.2)); fade.addColorStop(1, bg); ctx.fillStyle = fade; ctx.fillRect(0, r.y + r.h, W, r.h * 0.45); }
      } else {
        const d = Math.min(W * 0.62, h); ctx.strokeStyle = em; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.arc(W / 2, y + d / 2, d / 2 + 14 * u, 0, 7); ctx.stroke();
        picture(c, { x: (W - d) / 2, y, w: d, h: d }, { circle: true });
      }
      y += h + 60 * u;
    } else y = H * 0.26;
    y += kicker(c, s.kicker, M, y, W - 2 * M, em, "center") + 18 * u;
    if (s.kind === "chat") { bubbles(c, s.title + "\n" + (s.body || ""), { x: M + 20 * u, y, w: W - 2 * M - 40 * u, h: H - 160 * u - y }, { theirs: alpha(fg, 0.1), theirsInk: fg, mine: em, mineInk: ink(em) }); fin(); return; }
    const t = title(c, s.title, { x: M + 20 * u, y, w: W - 2 * M - 40 * u, h: (H - 170 * u - y) * 0.7, size: (s.kind === "stat" ? 190 : c.img ? 84 : 120) * u, color: fg, em, emItalic: true, align: "center" });
    body(c, s.body, { x: M + 60 * u, y: t.bottom + 22 * u, w: W - 2 * M - 120 * u, h: H - 170 * u - t.bottom, color: alpha(fg, 0.7), align: "center", size: 32 * u });
    if (s.kind === "cta") button(c, (c.s.cta || (c.doc.reel && c.doc.reel.end.cta)) || "Link in bio", W / 2, H - 250 * u, em, ink(em), 30 * u, "center");
    fin();
    function fin() { counter(c, W / 2, H - 76 * u, alpha(fg, 0.55), "center"); grain(c, 0.07); }
  } };

  // 4. COVER - full-bleed photo, masthead, cover lines
  R.THEMES.cover = { name: "Cover", fonts: "condensed", note: "Full-bleed photo, magazine masthead", draw(c) {
    let { ctx, W, H, u, s } = c, M = 70 * u;
    const base = c.D;
    ctx.fillStyle = c.img && !c.cut ? "#000" : c.P; ctx.fillRect(0, 0, W, H);
    if (c.img) { if (c.cut) { const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, c.P); g.addColorStop(1, mix(c.P, "#000", 0.45)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); picture(c, { x: W * 0.08, y: H * 0.16, w: W * 0.84, h: H * 0.56 }); } else picture(c, { x: 0, y: 0, w: W, h: H }); }
    const g = ctx.createLinearGradient(0, H * 0.35, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.82)"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const tg = ctx.createLinearGradient(0, 0, 0, H * 0.25); tg.addColorStop(0, "rgba(0,0,0,0.35)"); tg.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = tg; ctx.fillRect(0, 0, W, H * 0.25);
    const fg = "#FFFFFF", em = accentOn("#111111", c.P, c.L, c.D);
    if (s.kind === "chat") { const strip = (x) => String(x || "").replace(/^[^:\n]{1,18}:\s*/gm, ""); s = Object.assign({}, s, { title: strip(s.title), body: strip(s.body) }); }
    if (s.kind === "cover") fit(ctx, c.brand.toUpperCase(), { x: M, y: 40 * u, w: W - 2 * M, h: 200 * u, family: c.F.head, weight: c.F.hw, size: 260 * u, min: 60 * u, lh: 1, color: fg, align: "center", maxLines: 1, track: 0.01 });
    else { mark(c, M, 56 * u, 48 * u, fg); counter(c, W - M, 94 * u, alpha(fg, 0.8)); }
    if (s.kind === "cover") { ctx.font = `600 ${22 * u}px ${c.F.body}`; ctx.fillStyle = alpha(fg, 0.85); ctx.letterSpacing = `${4 * u}px`; ctx.fillText(`ISSUE ${String(c.i + 1).padStart(2, "0")} · ${new Date().getFullYear()}`, M, 270 * u); ctx.letterSpacing = "0px"; }
    const bh = s.body ? 170 * u : 0;
    const t = title(c, s.title, { x: M, y: H * 0.42, w: W - 2 * M, h: H * 0.58 - 170 * u - bh, size: (s.kind === "stat" ? 240 : 150) * u, color: fg, em, valign: "bottom" });
    if (s.kicker) { ctx.font = `700 ${26 * u}px ${c.F.body}`; const kw = ctx.measureText(s.kicker.toUpperCase()).width + 36 * u; ctx.fillStyle = em; ctx.fillRect(M, t.top - 64 * u, kw, 48 * u); ctx.fillStyle = ink(em); ctx.letterSpacing = `${2 * u}px`; ctx.fillText(s.kicker.toUpperCase().replace(/\*/g, ""), M + 18 * u, t.top - 30 * u); ctx.letterSpacing = "0px"; }
    if (s.kind === "chat") { /* chat on a cover reads as a cover line */ }
    body(c, s.body, { x: M, y: t.bottom + 20 * u, w: W - 2 * M, h: bh, color: alpha(fg, 0.88) });
    if (s.kind === "cta") button(c, (c.s.cta || (c.doc.reel && c.doc.reel.end.cta)) || "Link in bio", M, H - 130 * u - 70 * u, em, ink(em), 28 * u);
    swipe(c, W - M, H - 60 * u, fg); grain(c, 0.06);
  } };

  // 5. TWEET - the native, screenshot-able post
  R.THEMES.tweet = { name: "Post", fonts: "grotesk", note: "Native social post people screenshot", draw(c) {
    const { ctx, W, H, u, s } = c, M = 76 * u;
    const dark = lum(c.L) < 0.4, bg = dark ? "#0F0F10" : "#FFFFFF", fg = dark ? "#F2F2F2" : "#0F1419", sub = dark ? "#8B98A5" : "#536471";
    ctx.fillStyle = mix(c.P, bg, 0.82); ctx.fillRect(0, 0, W, H);
    const cx = 46 * u, cy = 46 * u, cw = W - 92 * u, ch = H - 92 * u;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.12)"; ctx.shadowBlur = 40 * u; ctx.shadowOffsetY = 10 * u; ctx.fillStyle = bg; rr(ctx, cx, cy, cw, ch, 34 * u); ctx.fill(); ctx.restore();
    const av = 92 * u, ax = cx + 44 * u, ay = cy + 50 * u;
    ctx.save(); ctx.beginPath(); ctx.arc(ax + av / 2, ay + av / 2, av / 2, 0, 7); ctx.clip(); ctx.fillStyle = c.P; ctx.fillRect(ax, ay, av, av);
    if (c.logo) contain(ctx, c.logo, ax + av / 2, ay + av / 2, av * 0.7, av * 0.7); else { ctx.fillStyle = ink(c.P); ctx.font = `800 ${av * 0.5}px ${c.F.head}`; ctx.textAlign = "center"; ctx.fillText(c.brand[0].toUpperCase(), ax + av / 2, ay + av * 0.68); ctx.textAlign = "left"; }
    ctx.restore();
    ctx.font = `700 ${34 * u}px ${c.F.body}`; ctx.fillStyle = fg; ctx.fillText(c.brand, ax + av + 24 * u, ay + 40 * u);
    const nw = ctx.measureText(c.brand).width; ctx.fillStyle = c.P; ctx.beginPath(); ctx.arc(ax + av + 24 * u + nw + 26 * u, ay + 29 * u, 15 * u, 0, 7); ctx.fill();
    ctx.strokeStyle = ink(c.P); ctx.lineWidth = 3.5 * u; ctx.beginPath(); ctx.moveTo(ax + av + nw + 43 * u, ay + 29 * u); ctx.lineTo(ax + av + nw + 49 * u, ay + 35 * u); ctx.lineTo(ax + av + nw + 58 * u, ay + 23 * u); ctx.stroke();
    ctx.font = `400 ${28 * u}px ${c.F.body}`; ctx.fillStyle = sub; ctx.fillText(`${c.handle} · ${s.kicker ? s.kicker.replace(/\*/g, "") : "now"}`, ax + av + 24 * u, ay + 80 * u);
    let y = ay + av + 40 * u; const tx = cx + 44 * u, tw = cw - 88 * u;
    if (s.kind === "chat") { y = bubbles(c, s.title + "\n" + (s.body || ""), { x: tx, y, w: tw, h: ch - (y - cy) - 140 * u }, { theirs: dark ? "#26282B" : "#EFF3F4", theirsInk: fg, mine: c.P, mineInk: ink(c.P) }); }
    else {
      const t = fit(ctx, s.title, { x: tx, y, w: tw, h: c.img ? H * 0.24 : H * 0.42, family: c.F.body, weight: 700, size: (c.img ? 62 : 84) * u, min: 34 * u, lh: 1.22, color: fg, em: c.P === bg ? c.D : accentOn(bg, c.P, c.D, c.L) });
      y = t.bottom + 18 * u;
      if (s.body) y = body(c, s.body, { x: tx, y, w: tw, h: 170 * u, color: fg, size: 36 * u, lh: 1.4 }).bottom + 26 * u;
    }
    if (c.img) { const h = cy + ch - 120 * u - y; if (h > 140 * u) { if (c.cut) { ctx.fillStyle = mix(c.P, bg, 0.75); rr(ctx, tx, y, tw, h, 26 * u); ctx.fill(); picture(c, { x: tx + 30 * u, y: y + 30 * u, w: tw - 60 * u, h: h - 60 * u }); } else picture(c, { x: tx, y, w: tw, h }, { radius: 26 * u }); } }
    if (s.kind === "cta") button(c, (c.s.cta || (c.doc.reel && c.doc.reel.end.cta)) || "Link in bio", tx, cy + ch - 230 * u, c.P, ink(c.P), 30 * u);
    const fy = cy + ch - 56 * u; ctx.font = `500 ${28 * u}px ${c.F.body}`; ctx.fillStyle = sub;
    const stats = [["♡", `${(9 + c.i * 3.7).toFixed(1)}K`], ["⟲", `${(1.2 + c.i * 0.8).toFixed(1)}K`], ["◌", `${120 + c.i * 41}`], ["↗", "Share"]];
    stats.forEach(([g, v], k) => ctx.fillText(`${g}  ${v}`, tx + k * (tw / 4), fy));
    counter(c, cx + cw - 44 * u, ay + 40 * u, sub);
  } };

  // 6. CHAT - the story told as a conversation
  R.THEMES.chat = { name: "Chat", fonts: "grotesk", note: "Your story as a text conversation", draw(c) {
    const { ctx, W, H, u, s } = c, M = 56 * u;
    const bg = mix(lum(c.D) < 0.2 ? c.D : "#101214", "#0B0D0F", 0.4), fg = "#ECEDEE";
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = alpha("#FFFFFF", 0.035); for (let y = 30; y < H; y += 64 * u) for (let x = ((y / (64 * u)) % 2) * 32 * u; x < W; x += 64 * u) { ctx.beginPath(); ctx.arc(x, y, 3 * u, 0, 7); ctx.fill(); }
    ctx.fillStyle = mix(bg, "#FFFFFF", 0.06); ctx.fillRect(0, 0, W, 150 * u);
    const av = 76 * u; ctx.save(); ctx.beginPath(); ctx.arc(M + av / 2, 75 * u, av / 2, 0, 7); ctx.clip(); ctx.fillStyle = c.P; ctx.fillRect(M, 75 * u - av / 2, av, av);
    if (c.logo) contain(ctx, c.logo, M + av / 2, 75 * u, av * 0.7, av * 0.7); else { ctx.fillStyle = ink(c.P); ctx.font = `800 ${av * 0.5}px ${c.F.head}`; ctx.textAlign = "center"; ctx.fillText(c.brand[0].toUpperCase(), M + av / 2, 75 * u + av * 0.18); ctx.textAlign = "left"; } ctx.restore();
    ctx.font = `700 ${34 * u}px ${c.F.body}`; ctx.fillStyle = fg; ctx.fillText(c.brand, M + av + 22 * u, 68 * u);
    ctx.font = `400 ${24 * u}px ${c.F.body}`; ctx.fillStyle = c.P; ctx.fillText("online", M + av + 22 * u, 102 * u);
    counter(c, W - M, 86 * u, alpha(fg, 0.5));
    let y = 200 * u; const theirs = mix(bg, "#FFFFFF", 0.1), mine = c.P;
    if (s.kicker) { ctx.font = `600 ${22 * u}px ${c.F.body}`; const tw = ctx.measureText(s.kicker.toUpperCase()).width + 40 * u; ctx.fillStyle = alpha("#FFFFFF", 0.08); rr(ctx, (W - tw) / 2, y, tw, 44 * u, 22 * u); ctx.fill(); ctx.fillStyle = alpha(fg, 0.7); ctx.textAlign = "center"; ctx.fillText(s.kicker.toUpperCase().replace(/\*/g, ""), W / 2, y + 30 * u); ctx.textAlign = "left"; y += 80 * u; }
    const convo = s.kind === "chat" ? s.title + "\n" + (s.body || "") : `${c.s.kind === "cta" ? c.brand : "Friend"}: ${s.title.replace(/\*/g, "")}` + (s.body ? `\nYou: ${s.body.replace(/\*/g, "")}` : "");
    const big = !c.img;
    y = bubbles(c, convo, { x: M, y, w: W - 2 * M, h: H - y - 200 * u }, { theirs, theirsInk: fg, mine, mineInk: ink(mine), size: big ? 46 : 38 });
    if (c.img) { const h = Math.min(H - y - 190 * u, W * 0.78); if (h > 160 * u) { const w = (W - 2 * M) * 0.72, x = W - M - w; ctx.fillStyle = mine; rr(ctx, x - 8 * u, y - 8 * u, w + 16 * u, h + 16 * u, 34 * u); ctx.fill(); if (c.cut) { ctx.fillStyle = mix(mine, "#fff", 0.6); rr(ctx, x, y, w, h, 28 * u); ctx.fill(); picture(c, { x: x + 20 * u, y: y + 20 * u, w: w - 40 * u, h: h - 40 * u }); } else picture(c, { x, y, w, h }, { radius: 28 * u }); } }
    ctx.fillStyle = mix(bg, "#FFFFFF", 0.06); ctx.fillRect(0, H - 130 * u, W, 130 * u);
    ctx.fillStyle = mix(bg, "#FFFFFF", 0.12); rr(ctx, M, H - 100 * u, W - 2 * M - 100 * u, 70 * u, 35 * u); ctx.fill();
    ctx.font = `400 ${28 * u}px ${c.F.body}`; ctx.fillStyle = alpha(fg, 0.45); ctx.fillText(s.kind === "cta" ? ((c.s.cta || (c.doc.reel && c.doc.reel.end.cta)) || "Link in bio") : "Message", M + 34 * u, H - 55 * u);
    ctx.fillStyle = c.P; ctx.beginPath(); ctx.arc(W - M - 36 * u, H - 65 * u, 36 * u, 0, 7); ctx.fill();
    ctx.fillStyle = ink(c.P); ctx.beginPath(); ctx.moveTo(W - M - 50 * u, H - 80 * u); ctx.lineTo(W - M - 18 * u, H - 65 * u); ctx.lineTo(W - M - 50 * u, H - 50 * u); ctx.closePath(); ctx.fill();
  } };

  // 7. SWISS - grid, huge numerals, precise
  R.THEMES.swiss = { name: "Swiss", fonts: "tech", note: "Grid, huge numbers, precise", draw(c) {
    const { ctx, W, H, u, s } = c, M = 72 * u;
    const bg = lum(c.L) > 0.6 ? c.L : "#F4F3EF", fg = lum(c.D) < 0.25 ? c.D : "#141414", em = accentOn(bg, c.P, c.D, c.L);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = alpha(fg, 0.07); ctx.lineWidth = 1.5 * u; for (let k = 1; k < 6; k++) { ctx.beginPath(); ctx.moveTo((W / 6) * k, 0); ctx.lineTo((W / 6) * k, H); ctx.stroke(); }
    ctx.fillStyle = em; ctx.fillRect(0, 0, 18 * u, H);
    mark(c, M, 56 * u, 44 * u, fg); counter(c, W - M, 92 * u, fg);
    const num = s.kind === "cover" || s.single ? "↘" : s.kind === "cta" ? "→" : String(c.i).padStart(2, "0");
    ctx.font = `700 ${300 * u}px ${c.F.head}`; ctx.fillStyle = em; ctx.letterSpacing = `${-12 * u}px`; ctx.fillText(num, M - 10 * u, 400 * u); ctx.letterSpacing = "0px";
    let y = H * 0.42;
    if (c.img) { // the picture sits in the top-right grid cell; the copy always starts below it
      const sz = W * 0.44, ih = Math.min(sz * 1.15, H * 0.4), x = W - M - sz, iy = 150 * u;
      if (c.cut) { ctx.fillStyle = mix(bg, em, 0.14); ctx.fillRect(x, iy, sz, ih); }
      picture(c, { x, y: iy, w: sz, h: ih });
      y = Math.max(y, iy + ih + 50 * u);
    }
    y += kicker(c, s.kicker, M, y, W - 2 * M, alpha(fg, 0.6)) + 16 * u;
    ctx.fillStyle = fg; ctx.fillRect(M, y, 120 * u, 6 * u); y += 40 * u;
    if (s.kind === "chat") { bubbles(c, s.title + "\n" + (s.body || ""), { x: M, y, w: W - 2 * M, h: H - y - 120 * u }, { theirs: mix(bg, fg, 0.08), theirsInk: fg, mine: fg, mineInk: bg }); return; }
    const t = title(c, s.title, { x: M, y, w: W - 2 * M, h: (H - y - 140 * u) * 0.72, size: (s.kind === "stat" ? 170 : 104) * u, color: fg, em });
    body(c, s.body, { x: M, y: t.bottom + 28 * u, w: W * 0.62, h: H - t.bottom - 150 * u, color: alpha(fg, 0.75), size: 32 * u });
    if (s.kind === "cta") button(c, (c.s.cta || (c.doc.reel && c.doc.reel.end.cta)) || "Link in bio", M, H - 210 * u, fg, bg, 28 * u);
    ctx.font = `500 ${22 * u}px ${c.F.body}`; ctx.fillStyle = alpha(fg, 0.55); ctx.fillText(c.handle, M, H - 60 * u); swipe(c, W - M, H - 60 * u, fg);
  } };

  // 8. MESH - soft brand-colour light, a glass card; one continuous canvas across the swipe
  R.THEMES.mesh = { name: "Glow", fonts: "quirky", note: "Soft brand light, glass card", draw(c) {
    const { ctx, W, H, u, s } = c, M = 64 * u;
    ctx.fillStyle = mix(c.D, "#000", 0.25); ctx.fillRect(0, 0, W, H);
    const blobs = [[0.2, 0.15, c.P], [1.1, 0.7, mix(c.P, c.L, 0.45)], [2.0, 0.25, mix(c.P, "#FFFFFF", 0.25)], [2.9, 0.8, c.P], [3.8, 0.3, mix(c.P, c.L, 0.3)], [4.7, 0.75, c.P], [5.6, 0.2, mix(c.P, "#fff", 0.3)], [6.5, 0.7, c.P], [7.4, 0.3, mix(c.P, c.L, 0.4)], [8.3, 0.8, c.P]];
    for (const [bx, by, col] of blobs) { const x = (bx - c.i) * W, y = by * H; if (x < -W || x > 2 * W) continue; const g = ctx.createRadialGradient(x, y, 0, x, y, W * 0.8); g.addColorStop(0, alpha(col, 0.75)); g.addColorStop(1, alpha(col, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    const fg = "#FFFFFF";
    mark(c, M, 56 * u, 46 * u, fg); counter(c, W - M, 92 * u, alpha(fg, 0.8));
    let cardY = c.img ? H * 0.52 : H * 0.24;
    if (c.img) { if (c.cut) picture(c, { x: W * 0.12, y: 130 * u, w: W * 0.76, h: cardY - 90 * u }); else picture(c, { x: M, y: 150 * u, w: W - 2 * M, h: cardY - 190 * u }, { radius: 36 * u }); }
    const ch = H - cardY - 70 * u;
    ctx.save(); ctx.fillStyle = "rgba(255,255,255,0.13)"; ctx.strokeStyle = "rgba(255,255,255,0.32)"; ctx.lineWidth = 2 * u; rr(ctx, M, cardY, W - 2 * M, ch, 40 * u); ctx.fill(); ctx.stroke(); ctx.restore();
    let y = cardY + 54 * u; const x = M + 50 * u, w = W - 2 * M - 100 * u;
    y += kicker(c, s.kicker, x, y, w, alpha(fg, 0.8)) + 14 * u;
    if (s.kind === "chat") { bubbles(c, s.title + "\n" + (s.body || ""), { x, y, w, h: cardY + ch - y - 40 * u }, { theirs: "rgba(255,255,255,0.18)", theirsInk: fg, mine: "#FFFFFF", mineInk: "#111" }); grain(c, 0.06); return; }
    const t = title(c, s.title, { x, y, w, h: (cardY + ch - y - 50 * u) * (s.body ? 0.66 : 0.92), size: (s.kind === "stat" ? 170 : c.img ? 82 : 112) * u, color: fg, em: mix(c.P, "#FFFFFF", 0.55) });
    body(c, s.body, { x, y: t.bottom + 20 * u, w, h: cardY + ch - t.bottom - 60 * u, color: alpha(fg, 0.85), size: 32 * u });
    if (s.kind === "cta") button(c, (c.s.cta || (c.doc.reel && c.doc.reel.end.cta)) || "Link in bio", x, cardY + ch - 140 * u, "#FFFFFF", "#111111", 28 * u);
    swipe(c, W - M - 30 * u, H - 30 * u, fg); grain(c, 0.06);
  } };


  // ================================================================== CAROUSEL: its own design system
  /* A carousel is ONE piece cut into slides, the way a designer builds it: a strict grid and header on every slide,
     a ribbon that flows from slide to slide, the cover photo bleeding into slide 2, a progress bar, and a composed
     layout for each slide type. Single posts never use this (they keep R.slide). */
  const MOOD = { bold: "brand", editorial: "paper", swiss: "paper", tweet: "paper", noir: "dark", cover: "dark", chat: "dark", mesh: "dark" };
  const STAT = /([₹$€]?\s?\d[\d.,]*\s?(?:%|★|x|k|K|L|lakh|cr|crore|sec|secs|seconds|min|mins|minutes|hrs?|hours?|ghante|days?)?)/;

  function cLook(c) {
    const mood = MOOD[c.doc.look.theme] || "dark";
    const bg = mood === "paper" ? (lum(c.L) > 0.6 ? mix(c.L, "#F3EEE6", 0.5) : "#F3EEE6")
      : mood === "brand" ? c.P : mix(lum(c.D) < 0.2 ? c.D : "#141210", "#000", 0.25);
    const fg = ink(bg);
    const acc = mood === "brand" ? (lum(c.D) < 0.3 ? c.D : "#141210") : accentOn(bg, c.P, c.D, c.L);
    return { mood, bg, fg, acc, soft: alpha(fg, 0.64), faint: alpha(fg, 0.12), mark: mood === "brand" ? alpha(fg, 0.22) : alpha(acc, 0.3) };
  }
  const M = (c) => 84 * c.u;
  const ribbonY = (c, gx) => c.H * (0.835 + 0.045 * Math.sin((gx / (c.W * 1.25)) * Math.PI + 0.7));

  function ribbon(c, k) { // one continuous line through every slide; it ends with a dot on the last one
    const { ctx, W, u } = c, endX = (c.n - 1) * W + W * 0.5;
    const x0 = c.i * W - 40 * u, x1 = Math.min((c.i + 1) * W + 40 * u, endX);
    if (x1 <= x0) return;
    ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
    const path = (dy) => { ctx.beginPath(); for (let gx = x0; gx <= x1; gx += 6 * u) { const x = gx - c.i * W, y = ribbonY(c, gx) + dy; gx === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } };
    path(-44 * u); ctx.strokeStyle = k.faint; ctx.lineWidth = 2.5 * u; ctx.stroke();
    path(0); ctx.strokeStyle = k.mood === "brand" ? alpha(k.fg, 0.9) : k.acc; ctx.lineWidth = 22 * u; ctx.stroke();
    if (c.i === c.n - 1) { ctx.fillStyle = k.mood === "brand" ? k.fg : k.acc; ctx.beginPath(); ctx.arc(endX - c.i * W, ribbonY(c, endX), 30 * u, 0, 7); ctx.fill(); }
    ctx.restore();
  }

  function chrome(c, k) { // header (mark + counter + rule) and footer (progress + swipe) on every slide
    const { ctx, W, H, u } = c, m = M(c);
    mark(c, m, 54 * u, 46 * u, k.fg);
    ctx.font = `600 ${22 * u}px ${c.F.body}`; ctx.fillStyle = k.soft; ctx.textAlign = "right"; ctx.letterSpacing = `${4 * u}px`;
    ctx.fillText(`${String(c.i + 1).padStart(2, "0")} — ${String(c.n).padStart(2, "0")}`, W - m, 86 * u); ctx.textAlign = "left"; ctx.letterSpacing = "0px";
    ctx.fillStyle = k.faint; ctx.fillRect(m, 124 * u, W - 2 * m, 1.5 * u);
    const y = H - 62 * u, w = (W - 2 * m - 190 * u) / c.n;
    for (let j = 0; j < c.n; j++) { ctx.fillStyle = j <= c.i ? (k.mood === "brand" ? k.fg : k.acc) : k.faint; rr(ctx, m + j * w, y - 3 * u, w - 8 * u, 6 * u, 3 * u); ctx.fill(); }
    if (c.i < c.n - 1) {
      ctx.font = `700 ${22 * u}px ${c.F.body}`; ctx.fillStyle = k.fg; ctx.textAlign = "right"; ctx.letterSpacing = `${4 * u}px`;
      ctx.fillText("SWIPE", W - m - 54 * u, y + 8 * u); ctx.letterSpacing = "0px"; ctx.textAlign = "left";
      ctx.strokeStyle = k.fg; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.moveTo(W - m - 42 * u, y); ctx.lineTo(W - m, y);
      ctx.moveTo(W - m - 13 * u, y - 12 * u); ctx.lineTo(W - m, y); ctx.lineTo(W - m - 13 * u, y + 12 * u); ctx.stroke();
    } else {
      ctx.font = `600 ${22 * u}px ${c.F.body}`; ctx.fillStyle = k.soft; ctx.textAlign = "right"; ctx.fillText(c.handle, W - m, y + 8 * u); ctx.textAlign = "left";
    }
  }

  function eyebrow(c, k, text, x, y) { // a small label in a pill
    if (!text) return 0;
    const ctx = c.ctx, u = c.u, t = text.replace(/\*/g, "").toUpperCase();
    ctx.font = `700 ${21 * u}px ${c.F.body}`; ctx.letterSpacing = `${3 * u}px`;
    const w = ctx.measureText(t).width + 36 * u;
    ctx.fillStyle = k.mood === "brand" ? alpha(k.fg, 0.12) : alpha(k.acc, 0.16); rr(ctx, x, y, w, 46 * u, 23 * u); ctx.fill();
    ctx.fillStyle = k.mood === "brand" ? k.fg : k.acc; ctx.fillText(t, x + 18 * u, y + 31 * u); ctx.letterSpacing = "0px";
    return 46 * u;
  }
  const head = (c, k, text, box, o) => title(c, text, box, Object.assign({ color: k.fg, em: k.fg, emBox: k.mark, lh: 1.02 }, o));
  const copy = (c, k, text, box, o) => body(c, text, box, Object.assign({ color: k.soft, size: 34 * c.u, lh: 1.42 }, o));

  function firstPhoto(c) { // the cover's photo (not a cut-out), which bleeds into slide 2
    const s0 = (c.doc.carousel || [])[0];
    const a = s0 && s0.img && (c.doc.library || []).find((x) => x.id === s0.img);
    const img = a && R.ready(a.url);
    return img && !isCutout(img) ? { img, f: s0.focus || {} } : null;
  }
  function bleed(c, ph) { // global box [0.57W .. 1.23W] - slide 1 shows its left part, slide 2 the rest
    const { ctx, W, H, u } = c, gx = 0.57 * W, gw = 0.66 * W, y = 0.165 * H, h = 0.58 * H, x = gx - c.i * W;
    ctx.save(); rr(ctx, x, y, gw, h, 34 * u); ctx.clip(); cover(ctx, ph.img, x, y, gw, h, ph.f); ctx.restore();
    if (c.i === 0) c.hit = { x, y, w: W - x, h };
  }

  const LAYOUT = {
    cover(c, k) {
      const { W, H, u } = c, m = M(c), s = c.s, ph = firstPhoto(c), cut = c.img && c.cut;
      const w = ph || cut ? W * 0.5 : W - 2 * m;
      let y = 190 * u;
      y += eyebrow(c, k, s.kicker, m, y) + 34 * u;
      const t = head(c, k, s.title, { x: m, y, w, h: H * 0.42, size: (ph || cut ? 104 : 132) * u });
      copy(c, k, s.body, { x: m, y: t.bottom + 28 * u, w: w - 10 * u, h: H * 0.7 - t.bottom - 28 * u });
      if (ph) bleed(c, ph);
      else if (cut) {
        const cx = W * 0.76, cy = H * 0.5;
        c.ctx.fillStyle = k.mood === "brand" ? alpha(k.fg, 0.1) : alpha(k.acc, 0.16); c.ctx.beginPath(); c.ctx.arc(cx, cy, W * 0.22, 0, 7); c.ctx.fill();
        picture(c, { x: W * 0.52, y: H * 0.22, w: W * 0.46, h: H * 0.56 });
      }
    },
    point(c, k, left) {
      const { ctx, W, H, u } = c, m = left || M(c), s = c.s, hasImg = c.img && !left;
      ctx.font = `${c.F.hw} ${200 * u}px ${c.F.head}`; ctx.strokeStyle = k.mood === "brand" ? alpha(k.fg, 0.35) : alpha(k.acc, 0.55); ctx.lineWidth = 2.5 * u;
      ctx.strokeText(String(c.i).padStart(2, "0"), m - 6 * u, 330 * u);
      const w = hasImg ? W * 0.56 - m : W - m - M(c);
      const tm = head(c, k, s.title, { x: m, y: 0, w, h: H * 0.3, size: 92 * u, draw: false });  // measure, then centre the block
      const bm = s.body ? copy(c, k, s.body, { x: m, y: 0, w, h: H * 0.2, draw: false }).height : 0;
      const block = (s.kicker ? 72 * u : 0) + tm.height + (bm ? bm + 24 * u : 0);
      let y = Math.max(360 * u, 360 * u + (H * 0.76 - 360 * u - block) / 2);
      y += eyebrow(c, k, s.kicker, m, y) + (s.kicker ? 26 * u : 0);
      const t = head(c, k, s.title, { x: m, y, w, h: H * 0.3, size: 92 * u });
      copy(c, k, s.body, { x: m, y: t.bottom + 24 * u, w, h: H * 0.74 - t.bottom - 24 * u });
      if (hasImg) {
        const bx = W * 0.6, by = 400 * u, bw = W * 0.4 - M(c), bh = H * 0.36;
        if (c.cut) { ctx.fillStyle = alpha(k.acc, 0.15); rr(ctx, bx, by, bw, bh, 28 * u); ctx.fill(); picture(c, { x: bx + 16 * u, y: by + 16 * u, w: bw - 32 * u, h: bh - 32 * u }); }
        else { ctx.fillStyle = k.mood === "brand" ? alpha(k.fg, 0.9) : k.acc; rr(ctx, bx + 14 * u, by + 14 * u, bw, bh, 26 * u); ctx.fill(); picture(c, { x: bx, y: by, w: bw, h: bh }, { radius: 26 * u }); }
      }
    },
    stat(c, k) {
      const { W, H, u } = c, m = M(c), s = c.s, raw = s.title.replace(/\*/g, ""), mt = raw.match(STAT);
      if (!mt) return LAYOUT.point(c, k);
      let y = 210 * u;
      y += eyebrow(c, k, s.kicker, m, y) + 20 * u;
      const big = fit(c.ctx, mt[1].trim(), { x: m, y, w: W - 2 * m, h: H * 0.3, family: c.F.head, weight: c.F.hw, size: 330 * u, min: 120 * u, lh: 1, color: k.mood === "brand" ? k.fg : k.acc, maxLines: 1, track: -0.02 });
      const label = raw.replace(mt[1], "").replace(/^[\s,:–-]+|[\s,:–-]+$/g, "");
      const t = label ? head(c, k, label, { x: m, y: big.bottom + 20 * u, w: W * 0.78, h: H * 0.2, size: 70 * u }) : big;
      copy(c, k, s.body, { x: m, y: t.bottom + 24 * u, w: W * 0.72, h: H * 0.74 - t.bottom - 24 * u });
    },
    quote(c, k) {
      const { ctx, W, H, u } = c, m = M(c), s = c.s;
      ctx.font = `400 ${300 * u}px 'Instrument Serif'`; ctx.fillStyle = k.mood === "brand" ? alpha(k.fg, 0.5) : k.acc; ctx.fillText("“", m - 14 * u, 420 * u);
      const text = s.title.replace(/^["“'‘]+|["”'’]+$/g, "");
      const t = fit(ctx, text, { x: m, y: 400 * u, w: W - 2 * m, h: H * 0.36, family: "'Instrument Serif'", weight: 400, size: 96 * u, min: 44 * u, lh: 1.08,
        color: k.fg, em: k.mood === "brand" ? k.fg : k.acc, emItalic: true });
      if (s.body) { ctx.fillStyle = k.mood === "brand" ? k.fg : k.acc; ctx.fillRect(m, t.bottom + 40 * u, 70 * u, 3 * u); copy(c, k, s.body, { x: m, y: t.bottom + 64 * u, w: W * 0.7, h: 140 * u, size: 30 * u }); }
    },
    chat(c, k) {
      const { ctx, W, H, u } = c, m = M(c), s = c.s;
      let y = 190 * u;
      y += eyebrow(c, k, s.kicker || "The chat", m, y) + 30 * u;
      ctx.fillStyle = k.mood === "paper" ? "#FFFFFF" : alpha(k.fg, 0.06); rr(ctx, m, y, W - 2 * m, H * 0.74 - y, 36 * u); ctx.fill();
      bubbles(c, s.title + "\n" + (s.body || ""), { x: m + 34 * u, y: y + 40 * u, w: W - 2 * m - 68 * u, h: H * 0.74 - y - 70 * u },
        { theirs: k.mood === "paper" ? "#EFEAE2" : alpha(k.fg, 0.1), theirsInk: k.mood === "paper" ? "#141210" : k.fg, mine: k.mood === "brand" ? k.fg : k.acc, mineInk: ink(k.mood === "brand" ? k.fg : k.acc), size: 40 });
    },
    product(c, k) {
      const { ctx, W, H, u } = c, m = M(c), s = c.s;
      if (!c.img) return LAYOUT.point(c, k);
      let y = 180 * u;
      y += eyebrow(c, k, s.kicker, m, y) + 22 * u;
      const t = head(c, k, s.title, { x: m, y, w: W - 2 * m, h: H * 0.16, size: 74 * u });
      const cx = W / 2, cy = t.bottom + (H * 0.76 - t.bottom) / 2, r = Math.min(W * 0.19, (H * 0.76 - t.bottom) * 0.4);
      ctx.fillStyle = k.mood === "brand" ? alpha(k.fg, 0.1) : alpha(k.acc, 0.17); ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
      ctx.strokeStyle = k.faint; ctx.lineWidth = 2 * u; ctx.beginPath(); ctx.arc(cx, cy, r * 1.25, 0, 7); ctx.stroke();
      picture(c, { x: cx - r * 1.1, y: cy - r * 1.1, w: r * 2.2, h: r * 2.2 }, c.cut ? {} : { circle: true });
      // feature callouts in the side columns, each with a leader line to the product
      const feats = String(s.body || "").split(/\s*(?:,|·|;|\||\band\b)\s*|\.\s+(?=[A-Z0-9₹])|\.$/).map((x) => x.trim()).filter((x) => x.length > 2).slice(0, 4);
      const colW = cx - r * 1.3 - m - 24 * u, spots = [[-1, -0.45], [1, -0.45], [-1, 0.45], [1, 0.45]];
      feats.forEach((f, j) => {
        const [side, dy] = spots[j], ey = cy + dy * r * 1.3, ex = cx + side * r * 1.08, tx = side < 0 ? m : cx + r * 1.3 + 24 * u;
        const col = k.mood === "brand" ? k.fg : k.acc;
        ctx.strokeStyle = col; ctx.lineWidth = 2.5 * u; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(side < 0 ? tx + colW + 12 * u : tx - 12 * u, ey); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(ex, ey, 7 * u, 0, 7); ctx.fill();
        fit(ctx, f, { x: tx, y: ey - 60 * u, w: colW, h: 120 * u, family: c.F.body, weight: 600, size: 30 * u, min: 18 * u, lh: 1.25, color: k.fg, valign: "middle", align: side < 0 ? "right" : "left" });
      });
    },
    cta(c, k) {
      const { ctx, W, H, u } = c, m = M(c), s = c.s;
      let y = H * 0.22;
      const t = head(c, k, s.title, { x: m, y, w: W - 2 * m, h: H * 0.3, size: 116 * u, align: "center", valign: "middle" });
      if (s.body) y = copy(c, k, s.body, { x: m + 60 * u, y: t.bottom + 26 * u, w: W - 2 * m - 120 * u, h: 140 * u, align: "center" }).bottom; else y = t.bottom;
      const bg = k.mood === "brand" ? k.fg : k.acc;
      button(c, s.cta || (c.doc.reel && c.doc.reel.end && c.doc.reel.end.cta) || "Link in bio", W / 2, y + 50 * u, bg, ink(bg), 34 * u, "center");
    },
  };

  R.carousel = function (ctx, W, H, doc, slide, i, n) {
    if (R.worldSlide && R.isWorld(doc)) return R.worldSlide(ctx, W, H, doc, slide, i, n, true);
    const c = C(ctx, W, H, doc, slide, i, n);
    const k = cLook(c);
    ctx.save(); ctx.clearRect(0, 0, W, H);
    try {
      ctx.fillStyle = k.bg; ctx.fillRect(0, 0, W, H);
      if (k.mood === "dark") { const g = ctx.createRadialGradient(W * 0.85, H * 0.1, 0, W * 0.85, H * 0.1, W); g.addColorStop(0, alpha(c.P, 0.18)); g.addColorStop(1, alpha(c.P, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
      ribbon(c, k);
      const ph = c.i === 1 && firstPhoto(c);
      if (ph) bleed(c, ph); // the cover photo carries on into slide 2; this slide's content moves right
      const kind = LAYOUT[c.s.kind] ? c.s.kind : "point";
      if (ph && kind !== "cta") LAYOUT.point(c, k, W * 0.3); else LAYOUT[kind](c, k);
      chrome(c, k);
      grain(c, k.mood === "paper" ? 0.04 : 0.06);
    } catch (e) { console.error(e); }
    ctx.restore();
    return c.hit;
  };

  R.ASPECTS = { "4:5": [1080, 1350], "1:1": [1080, 1080], "9:16": [1080, 1920] };

  /* draws one carousel slide; returns the image hit box (for drag-to-reposition) */
  R.slide = function (ctx, W, H, doc, slide, i, n) {
    if (R.worldSlide && R.isWorld(doc, slide)) return R.worldSlide(ctx, W, H, doc, slide, i, n);
    const c = C(ctx, W, H, doc, slide, i, n);
    ctx.save(); ctx.clearRect(0, 0, W, H);
    try { (R.THEMES[slide.theme || doc.look.theme] || R.THEMES.bold).draw(c); } catch (e) { console.error(e); }
    ctx.restore();
    return c.hit;
  };

  // ================================================================== REEL
  const ease = { out: (t) => 1 - Math.pow(1 - t, 3), back: (t) => { const s = 1.7; t -= 1; return t * t * ((s + 1) * t + s) + 1; }, expo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)), inout: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) };
  const TR = 0.36;
  R.GRADES = {
    mono: "grayscale(1) contrast(1.13)",
    vintage: "sepia(.32) contrast(.93) saturate(.84)",
    pastel: "brightness(1.08) contrast(.9) saturate(.78)",
    teal: "hue-rotate(8deg) saturate(.86) contrast(1.09)",
    filmic:  "contrast(1.09) saturate(1.06) brightness(0.98)",
    warm:    "contrast(1.06) saturate(1.13) sepia(0.14) brightness(1.01)",
    moody:   "contrast(1.17) saturate(0.84) brightness(0.92)",
    vibrant: "contrast(1.12) saturate(1.24) brightness(1.03)",
    clean:   "contrast(1.02) saturate(1.02)",
  };
  const PaceScale = { punchy: 1.35, cinematic: 1.0, story: 0.72 };
  let offA = null, offB = null;
  function off(W, H) { if (!offA || offA.width !== W || offA.height !== H) { offA = document.createElement("canvas"); offB = document.createElement("canvas"); offA.width = offB.width = W; offA.height = offB.height = H; } return [offA, offB]; }

  function sceneBg(c, sc, k, lt, dur, media, T) {
    const { ctx, W, H, u } = c, v = sc.visual || { type: "color" }, Rcfg = c.doc.reel || {};
    const move = sc.move && sc.move !== "auto" ? sc.move : Rcfg.cameraMove;
    const phase = clamp(lt / Math.max(.1,dur),0,1);
    const travel = .5 - .5 * Math.cos(Math.PI * phase);
    const direction = k % 2 ? -1 : 1;
    const cyc = [c.D, c.P, mix(c.D, c.P, 0.35), c.P, c.D];
    const base = cyc[k % cyc.length];
    let dark = lum(base) < 0.42;
    const a = v.asset && (c.doc.library || []).find((x) => x.id === v.asset);
    const el = a ? (a.video ? media.videos[a.id] : R.ready(a.url)) : null;
    const bpm = (T && T.bpm) || 100, beat = 60 / bpm, pace = PaceScale[Rcfg.pace || "cinematic"] || 1.0;
    const beatPhase = ((lt % beat) / beat), beatKick = Math.pow(1 - beatPhase, 3) * (sc.role === "payoff" || sc.role === "twist_hero" ? 0.018 : 0.008);
    if ((v.type === "image" || v.type === "video") && el && (a.video ? el.readyState >= 2 : true)) {
      const p = lt / Math.max(dur, 0.1), cam = sc.camera || "close_up";
      const snap = ease.expo(clamp(lt / 0.28, 0, 1));
      const tr = sc.transition || "cut";
      const whipIn = (tr === "whip" || tr === "zoom" || tr === "flash") ? (1 - snap) * 0.11 : 0;
      let z = (a.video ? (1.03 + 0.07 * pace * p) : (1.08 + 0.14 * pace * p)) + whipIn + beatKick;
      let dx = 0, dy = 0, rot = 0;
      if (cam === "fast_cut") z = 1.19 - 0.14 * snap + 0.06 * pace * p + beatKick;
      else if (cam === "pov") { z += 0.04; dx = Math.sin(lt * 2.8) * W * 0.009; dy = Math.cos(lt * 2.1) * H * 0.007; rot = Math.sin(lt * 1.9) * 0.008; }
      else if (cam === "close_up" || cam === "macro") z = (a.video ? 1.07 : 1.15) + 0.1 * pace * p + whipIn + beatKick;
      else if (cam === "wide") dx = (k % 2 ? -1 : 1) * W * 0.032 * (p - 0.5);
      else dx = (k % 2 ? -1 : 1) * W * 0.022 * p;
      if (move && move !== "auto") {
        dx = dy = rot = 0;
        z = 1;
        if (move === "push") z += (cam === "macro" ? .08 : .015) + .12 * travel;
        if (move === "glide") { z = 1.14; dx = W*.12*(travel-.5)*direction; }
        if (move === "snap") z += .19*(1-snap) + beatKick + .055*phase;
        if (move === "hand") {
          z = 1.06; dx = W*.009*Math.sin(lt*3.8); dy = H*.008*Math.cos(lt*2.1); rot = Math.sin(lt*1.9)*.009;
        }
      }
      if (Rcfg.style && !a.video && sc.role === "hook" && !isCutout(el)) {
        if (Rcfg.style === "luxury" || cam === "macro") {
          z *= 1.58;
          dy += H*.19;
        } else if (Rcfg.style === "energy") z *= 1.22;
      }
      ctx.fillStyle = "#060607"; ctx.fillRect(0, 0, W, H);
      const f = Object.assign({ x: 0.5, y: 0.45 }, sc.focus || {});
      const gradeFilter = R.GRADES[Rcfg.grade || "filmic"] || R.GRADES.filmic;
      ctx.save(); ctx.translate(W / 2 + dx, H / 2 + dy); if (rot) ctx.rotate(rot); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
      if (gradeFilter && "filter" in ctx) ctx.filter = gradeFilter;
      if (a.video) { const vw = el.videoWidth || W, vh = el.videoHeight || H; const s = Math.max(W / vw, H / vh); ctx.drawImage(el, (W - vw * s) * f.x, (H - vh * s) * f.y, vw * s, vh * s); }
      else if (isCutout(el)) { if ("filter" in ctx) ctx.filter = "none"; const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, mix(c.P, "#0a0a0c", 0.3)); g.addColorStop(1, mix(c.P, "#000", 0.65)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); contain(ctx, el, W / 2, H * 0.42, W * 0.8, H * 0.5, true); }
      else cover(ctx, el, 0, 0, W, H, f);
      if ("filter" in ctx) ctx.filter = "none";
      ctx.restore();
      // Subtle unified brand colour wash & crisp editorial contrast scrims (top + caption zone)
      ctx.save(); ctx.globalCompositeOperation = "soft-light"; ctx.globalAlpha = Rcfg.grade === "mono" ? 0 : Rcfg.grade === "clean" ? 0.04 : 0.14; ctx.fillStyle = c.P; ctx.fillRect(0, 0, W, H); ctx.restore();
      if (Rcfg.grade === "teal") {
        ctx.save(); ctx.globalCompositeOperation = "soft-light"; ctx.fillStyle = "rgba(15,92,108,.32)";
        ctx.fillRect(0,0,W,H); ctx.restore();
      }
      if (Rcfg.style === "luxury" && sc.role === "hook") {
        const light = ctx.createLinearGradient(0,0,W,H*.25);
        light.addColorStop(0,"rgba(8,11,7,.68)");
        light.addColorStop(.22+travel*.44,"rgba(8,11,7,.08)");
        light.addColorStop(1,"rgba(8,11,7,.56)");
        ctx.fillStyle=light; ctx.fillRect(0,0,W,H);
      }
      const gt = ctx.createLinearGradient(0, 0, 0, H * 0.16); gt.addColorStop(0, "rgba(0,0,0,0.42)"); gt.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = gt; ctx.fillRect(0, 0, W, H * 0.16);
      const gb = ctx.createLinearGradient(0, H * 0.58, 0, H); gb.addColorStop(0, "rgba(0,0,0,0)"); gb.addColorStop(0.55, "rgba(0,0,0,0.42)"); gb.addColorStop(1, "rgba(0,0,0,0.78)"); ctx.fillStyle = gb; ctx.fillRect(0, 0, W, H);
      return { fg: "#FFFFFF", em: accentOn("#111", c.P, c.L, c.D), pos: "low", film: true, box: { x: 84 * u, y: H * 0.72, w: W - 168 * u, h: H * 0.16 }, size: 54 };
    }
    if (v.type === "product" && el) {
      const darkBase = mix(c.D, "#09080A", 0.35), g = ctx.createLinearGradient(0, 0, W * 0.35, H);
      g.addColorStop(0, mix(c.P, darkBase, 0.45)); g.addColorStop(1, mix(darkBase, "#000", 0.5)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const p = lt / Math.max(dur, 0.1), sweepX = W * (0.25 + 0.5 * ease.inout(clamp(p, 0, 1)));
      const gl = ctx.createRadialGradient(sweepX, H * 0.38, 0, W / 2, H * 0.42, W * 0.68);
      gl.addColorStop(0, alpha(c.L || "#ffffff", 0.34)); gl.addColorStop(0.45, alpha(c.P, 0.18)); gl.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = gl; ctx.fillRect(0, 0, W, H);
      const pin = Rcfg.style ? 1 : ease.back(Math.min(1, lt / 0.55));
      const bob = move === "still" ? 0 : Math.sin(lt * 2.4) * H * 0.008;
      // Ground studio contact shadow
      ctx.save(); ctx.fillStyle = "rgba(0,0,0,0.46)"; ctx.beginPath(); ctx.ellipse(W / 2, H * 0.63 + bob * 0.3, W * 0.25 * (0.85 + 0.15 * pin), H * 0.022, 0, 0, 7); ctx.fill(); ctx.restore();
      ctx.save();
      if (move === "glide") ctx.translate(direction*W*.08*(travel-.5),0);
      if (Rcfg.style) ctx.filter = R.GRADES[Rcfg.grade] || "none";
      const zoomProd = Rcfg.style ? (move === "still" ? 1 : move === "snap" ? 1.1-.12*ease.out(Math.min(1,lt/.35)) : .94+.1*travel) : (0.86 + 0.14 * pin) + 0.05 * pace * p + beatKick;
      if (isCutout(el)) contain(ctx, el, W / 2, H * 0.41 + bob, W * 0.8, H * 0.47, true, zoomProd);
      else { const w = W * 0.72 * zoomProd, h = w * 1.18; ctx.save(); ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = 70; rr(ctx, (W - w) / 2, H * 0.4 - h / 2 + bob, w, h, W * 0.04); ctx.clip(); cover(ctx, el, (W - w) / 2, H * 0.4 - h / 2 + bob, w, h); ctx.restore(); }
      ctx.restore();
      const gb = ctx.createLinearGradient(0, H * 0.62, 0, H); gb.addColorStop(0, "rgba(0,0,0,0)"); gb.addColorStop(1, "rgba(0,0,0,0.68)"); ctx.fillStyle = gb; ctx.fillRect(0, 0, W, H);
      return { fg: "#FFFFFF", em: accentOn("#111", c.P, c.L, c.D), pos: "low", film: true, box: { x: 84 * u, y: H * 0.72, w: W - 168 * u, h: H * 0.16 }, size: 54 };
    }
    if (Rcfg.style) {
      const ground = k % 2 ? c.P : c.D, fg = ink(ground);
      ctx.fillStyle = ground; ctx.fillRect(0,0,W,H);
      ctx.save();
      ctx.translate(W*(.48 + direction*.2*travel),H*.5);
      ctx.rotate(-.32);
      ctx.strokeStyle = alpha(fg,.15);
      ctx.lineWidth = 2*u;
      if (Rcfg.style === "energy") {
        ctx.fillStyle = fg;
        for (let i=-4;i<=4;i++) {
          const x = W*(i*.29-phase*.27);
          ctx.fillRect(x,-H*.8,W*.16,H*.49);
          ctx.fillRect(-x,H*.31,W*.16,H*.49);
        }
      } else for(let j=0;j<13;j++) {
        ctx.beginPath();
        ctx.ellipse(0,0,W*(.25+j*.048),H*(.33+j*.046),travel*.15+j*.032,0,Math.PI*2);
        ctx.stroke();
      }
      ctx.restore();
      return {fg, em:accentOn(ground,c.L,c.P,c.D),pos:"mid"};
    }
    // colour scene: slow drifting gradient + one big soft shape
    const ang = lt * 0.18 + k;
    const g = ctx.createLinearGradient(W / 2 - Math.cos(ang) * W, H / 2 - Math.sin(ang) * H, W / 2 + Math.cos(ang) * W, H / 2 + Math.sin(ang) * H);
    g.addColorStop(0, base); g.addColorStop(1, mix(base, dark ? "#000" : "#fff", dark ? 0.35 : 0.15)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = alpha(ink(base), 0.06); ctx.beginPath(); ctx.arc(W * (0.8 - 0.1 * Math.sin(lt * 0.6)), H * (0.22 + 0.04 * k % 3), W * 0.55, 0, 7); ctx.fill();
    const fg = ink(base);
    return { fg, em: accentOn(base, base === c.P ? c.D : c.P, c.L, c.P), pos: "mid" };
  }

  function kinetic(c, sc, lt, dur, words, look, F) {
    const { ctx, W, H, u } = c, LH = F.lh || (F.caps ? 1.02 : 1.08);
    const text = sc.text || "";
    const toks = tokens(text, F.caps);
    if (!toks.length) return;
    const pos = look.pos;
    const box = look.box ? look.box : pos === "low" ? { x: 70 * u, y: H * 0.6, w: W - 140 * u, h: H * 0.28 } : { x: 80 * u, y: H * 0.24, w: W - 160 * u, h: H * 0.52 };
    const lay = fit(ctx, text, { x: box.x, y: box.y, w: box.w, h: box.h, family: F.head, weight: F.hw, caps: F.caps, size: (look.size || (pos === "low" ? 110 : 150)) * u, min: 46 * u, lh: LH, track: F.tight, draw: false, valign: pos === "low" ? "bottom" : "middle", align: "center" });
    const size = lay.size, lh = size * LH;
    ctx.font = `${F.hw} ${size}px ${F.head}${FALLBACK}`; ctx.letterSpacing = `${F.tight * size}px`;
    const lines = wrap(ctx, toks, box.w);
    const n = toks.filter((t) => !t.br).length;
    // word times: from the voice, else spread over the first 70% of the scene
    const times = words && words.length >= n ? words.slice(0, n) : Array.from({ length: n }, (_, k) => 0.1 + k * Math.min(0.32, (dur * 0.7) / Math.max(1, n)));
    let y = lay.top, w = 0;
    const anim = sc.anim || "pop";
    const blockIn = anim === "zoom" ? ease.expo(Math.min(1, lt / 0.5)) : 1;
    ctx.save();
    if (anim === "zoom") { const s = 1.35 - 0.35 * blockIn; ctx.translate(W / 2, lay.top + lay.height / 2); ctx.scale(s, s); ctx.translate(-W / 2, -(lay.top + lay.height / 2)); ctx.globalAlpha = blockIn; }
    const sp = lines.sp;
    let cursor = null;
    let charBudget = anim === "type" ? Math.floor(Math.max(0, lt - 0.1) * 26) : Infinity;
    lines.forEach((l, li) => {
      let x = box.x + (look.left ? 0 : (box.w - l.w) / 2) - sp;
      if (look.plate && l.toks.length) { // words on paper strips
        const t0 = times[w] ?? 0, q = ease.out(clamp((lt - t0 + 0.08) / 0.2, 0, 1));
        if (q > 0) { ctx.save(); ctx.fillStyle = look.plate[0]; ctx.translate(box.x + box.w / 2, y + lh / 2); ctx.rotate((li % 2 ? 1 : -1) * 0.012); ctx.fillRect(-l.w / 2 - size * 0.2, -lh * 0.47, (l.w + size * 0.4) * q, lh * 0.94); ctx.restore(); }
      }
      const lineIn = anim === "slide" ? ease.out(clamp((lt - 0.06 - li * 0.1) / 0.35, 0, 1)) : 1;
      for (const t of l.toks) {
        x += t.glue ? 0 : sp;
        const t0 = times[w] ?? 0, age = lt - t0; w++;
        let a = 1, s = 1, dy = 0, txt = t.t;
        if (look.film) {
          // Film subtitles: full sentence enters smoothly; currently spoken word gets crisp editorial emphasis
          const lineFade = ease.out(clamp(lt / 0.22, 0, 1));
          const spoken = age >= -0.05;
          const activeW = age >= -0.04 && w === times.filter((tt) => tt <= lt + 0.04).length;
          const pop = activeW ? 1.0 + 0.065 * (1 - clamp(age / 0.22, 0, 1)) : 1.0;
          a = lineFade * (spoken ? 1 : 0.52);
          dy = (1 - lineFade) * 10 * u;
          ctx.save(); ctx.globalAlpha *= a;
          ctx.translate(x + t.w / 2, y + lh * 0.55 + dy); ctx.scale(pop, pop); ctx.translate(-(x + t.w / 2), -(y + lh * 0.55 + dy));
          ctx.fillStyle = (t.em && spoken) || activeW ? look.em : look.fg;
          ctx.shadowColor = "rgba(0,0,0,0.85)"; ctx.shadowBlur = size * 0.36; ctx.shadowOffsetY = 2 * u;
          ctx.fillText(txt, x, y + lh * 0.8 + dy);
          ctx.restore();
          x += t.w;
          continue;
        }
        if (anim === "pop") { if (age < 0) { x += t.w; continue; } const p = clamp(age / 0.22, 0, 1); s = 0.6 + 0.4 * ease.back(p); a = clamp(age / 0.1, 0, 1); }
        if (anim === "slide") { dy = (1 - lineIn) * lh * 0.9; a = lineIn; }
        if (anim === "type") { if (charBudget <= 0) { x += t.w; continue; } if (charBudget < txt.length) txt = txt.slice(0, charBudget); charBudget -= txt.length + 1; }
        const active = anim === "pop" && age >= 0 && age < 0.45 && w === times.filter((tt) => tt <= lt).length;
        ctx.save(); ctx.globalAlpha *= a;
        ctx.translate(x + t.w / 2, y + lh * 0.55 + dy); ctx.scale(s, s); ctx.translate(-(x + t.w / 2), -(y + lh * 0.55 + dy));
        if (active && look.karaoke) { ctx.fillStyle = look.hi || look.em; rr(ctx, x - size * 0.08, y + lh * 0.06 + dy, t.w + size * 0.16, lh * 0.9, size * 0.14); ctx.fill(); ctx.fillStyle = ink(look.hi || look.em); }
        else ctx.fillStyle = look.plate ? (t.em ? (contrast(look.plate[2], look.plate[0]) > 2.6 ? look.plate[2] : look.plate[1]) : look.plate[1]) : t.em ? look.em : look.fg;
        if (pos === "low") { ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = size * 0.25; }
        ctx.fillText(txt, x, y + lh * 0.8 + dy);
        if (anim === "type") cursor = { x: x + ctx.measureText(txt).width + size * 0.06, y };
        ctx.restore();
        x += t.w;
      }
      y += lh;
    });
    if (anim === "type" && cursor && Math.floor(lt * 2.4) % 2 === 0) { ctx.fillStyle = look.em; ctx.fillRect(cursor.x, cursor.y + lh * 0.12, size * 0.06, lh * 0.75); }
    ctx.restore(); ctx.letterSpacing = "0px";
  }

  function subtitle(c, sc, lt, F) {
    if (!sc.vo || sc.vo.trim() === (sc.text || "").replace(/\*/g, "").trim()) return;
    const { ctx, W, H, u } = c;
    const r = fit(ctx, sc.vo, { x: 120 * u, y: H * 0.88, w: W - 240 * u, h: 120 * u, family: F.body, weight: 600, size: 34 * u, min: 22 * u, lh: 1.3, color: "#fff", align: "center", draw: false, valign: "top" });
    ctx.fillStyle = "rgba(0,0,0,0.55)"; rr(ctx, 100 * u, r.top - 16 * u, W - 200 * u, r.height + 32 * u, 18 * u); ctx.fill();
    fit(ctx, sc.vo, { x: 120 * u, y: H * 0.88, w: W - 240 * u, h: 120 * u, family: F.body, weight: 600, size: 34 * u, min: 22 * u, lh: 1.3, color: "#fff", align: "center", valign: "top" });
  }

  function drawScene(ctx, W, H, doc, T, k, lt, media, F) {
    const c = C(ctx, W, H, doc, null, k, T.scenes.length);
    const sc = T.scenes[k];
    const look = sceneBg(c, sc.s, k, lt, sc.dur, media, T);
    look.karaoke = look.karaoke !== false && doc.reel.captions !== false;
    if (look.done) { if (doc.reel.subs) subtitle(c, sc.s, lt, F); return; }
    const mode = doc.reel.typography;
    if (mode === "none") return;
    if (doc.reel.style) {
      F = ({serif:R.FONTS.editorial,bold:R.FONTS.condensed,quiet:R.FONTS.tech,spoken:R.FONTS.loud})[mode] || F;
      if (look.film) {
        const high = (sc.s.focus?.y > .58 || (doc.reel.style === "energy" && sc.s.role === "hook")) && sc.s.visual?.type !== "product";
        const y = high ? .09 : .585;
        look.box = {x:W*.075, y:H*y, w:W*.85, h:H*.225};
        look.size = ({serif:106, bold:115, quiet:56, spoken:68})[mode] || 78;
        if (doc.reel.style === "energy" && sc.s.role === "hook") {
          look.size = 165;
          look.left = true;
          look.box.h = H*.31;
        }
        look.film = mode === "spoken" && look.karaoke;
        look.em = mode === "serif" || mode === "quiet" ? "#fff" : look.em;
        if (high) {
          const shade = ctx.createLinearGradient(0,0,0,H*.42);
          shade.addColorStop(0,"rgba(0,0,0,.7)"); shade.addColorStop(1,"rgba(0,0,0,0)");
          ctx.fillStyle = shade; ctx.fillRect(0,0,W,H*.42);
        }
      }
      if (mode === "quiet" || doc.reel.style === "editorial") look.left = true;
    }
    kinetic(c, sc.s, lt, sc.dur, sc.words, look, F);
    if (doc.reel.subs) subtitle(c, sc.s, lt, F);
  }

  function endCard(ctx, W, H, doc, lt, F) {
    if (doc.reel.style) {
      const c = C(ctx,W,H,doc,null,0,1), bg = doc.reel.style === "editorial" ? "#f4f0e9" : doc.reel.style === "energy" ? c.P : c.D;
      const fg = ink(bg), p = ease.out(clamp(lt/.72,0,1));
      const face = ({serif:R.FONTS.editorial,bold:R.FONTS.condensed})[doc.reel.typography] || F;
      ctx.save(); ctx.fillStyle=bg; ctx.fillRect(0,0,W,H);
      ctx.globalAlpha *= p;
      ctx.translate(0,(1-p)*H*.034);
      if (doc.reel.style === "energy" || doc.reel.style === "motion") {
        ctx.fillStyle = fg;
        ctx.fillRect(W*.08,H*.205,W*.84*p,4*c.u);
        fit(ctx,c.brand,{x:W*.08,y:H*.22,w:W*.84,h:H*.1,family:F.body,weight:700,size:W*.056,min:W*.02,color:fg});
        fit(ctx,(doc.reel.end.line || "").toUpperCase(),{x:W*.075,y:H*.32,w:W*.85,h:H*.38,family:face.head,weight:face.hw,size:W*.19,min:W*.04,color:fg,lh:1.07,valign:"middle"});
        fit(ctx,doc.reel.end.cta || "",{x:W*.08,y:H*.76,w:W*.84,h:H*.1,family:F.body,weight:600,size:W*.045,min:W*.02,color:fg});
        if (c.logo) contain(ctx,c.logo,W*.79,H*.14,W*.24,H*.095);
        ctx.restore(); return;
      }
      if(c.logo) contain(ctx,c.logo,W*.5,H*.27,W*.37,H*.13);
      else fit(ctx,c.brand,{x:W*.08,y:H*.21,w:W*.84,h:H*.12,family:F.body,weight:600,size:W*.05,min:W*.023,color:fg,align:"center",valign:"middle"});
      ctx.fillStyle = fg; ctx.fillRect(W*(.5-.06*p),H*.36,W*.12*p,2*c.u);
      fit(ctx,doc.reel.end.line || "",{x:W*.08,y:H*.385,w:W*.84,h:H*.26,family:face.head,weight:face.hw,size:W*.104,min:W*.028,color:fg,align:"center",valign:"middle"});
      ctx.globalAlpha *= ease.out(clamp((lt-.48)/.42,0,1));
      fit(ctx,doc.reel.end.cta || "",{x:W*.09,y:H*.7,w:W*.82,h:H*.1,family:F.body,weight:600,size:W*.037,min:W*.022,color:fg,align:"center",valign:"middle"});
      ctx.restore(); return;
    }
    const hasVideo = (doc.reel.scenes || []).some((s) => (s.visual || {}).type === "video");
    if (!hasVideo && R.worldEnd && R.isWorld(doc)) return R.worldEnd(ctx, W, H, doc, lt);
    const c = C(ctx, W, H, doc, null, 0, 1), { u } = c, P = c.P;
    const g = ctx.createLinearGradient(0, 0, W * 0.4, H); g.addColorStop(0, P); g.addColorStop(1, mix(P, "#000", 0.4)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const fg = ink(P), p1 = ease.back(clamp(lt / 0.5, 0, 1)), p2 = ease.out(clamp((lt - 0.25) / 0.5, 0, 1)), p3 = ease.back(clamp((lt - 0.6) / 0.45, 0, 1));
    let y = H * 0.3;
    ctx.save(); ctx.globalAlpha = clamp(lt / 0.3, 0, 1);
    if (c.logo) { const s = 0.7 + 0.3 * p1; contain(ctx, c.logo, W / 2, y, W * 0.5 * s, H * 0.12 * s); y += H * 0.1; }
    else { fit(ctx, c.brand, { x: 80 * u, y: y - 80 * u, w: W - 160 * u, h: 160 * u, family: F.head, weight: F.hw, size: 120 * u * (0.8 + 0.2 * p1), min: 40 * u, color: fg, align: "center", maxLines: 1 }); y += 120 * u; }
    ctx.restore();
    ctx.save(); ctx.globalAlpha = p2; ctx.translate(0, (1 - p2) * 40 * u);
    const t = fit(ctx, doc.reel.end.line || "", { x: 80 * u, y, w: W - 160 * u, h: H * 0.26, family: F.head, weight: F.hw, caps: F.caps, size: 120 * u, min: 44 * u, lh: 1.05, color: fg, em: accentOn(P, c.D, c.L, P), align: "center", valign: "middle" });
    ctx.restore();
    if (doc.reel.end.cta) { ctx.save(); const by = t.bottom + 70 * u; ctx.translate(W / 2, by + 40 * u); ctx.scale(p3, p3); ctx.translate(-W / 2, -(by + 40 * u)); button(c, doc.reel.end.cta, W / 2, by, c.D === P ? "#111" : c.D, ink(c.D === P ? "#111" : c.D), 36 * u, "center"); ctx.restore(); }
    ctx.font = `600 ${30 * u}px ${F.body}`; ctx.fillStyle = alpha(fg, 0.75 * p2); ctx.textAlign = "center"; ctx.fillText(c.handle, W / 2, H - 120 * u); ctx.textAlign = "left";
  }

  /* T = timeline {scenes:[{s, start, dur, words}], endStart, endDur, total}; media.videos = {assetId: <video>} */
  R.reel = function (ctx, W, H, doc, T, t, media) {
    media = media || { videos: {} };
    const theme = R.THEMES[doc.look.theme] || R.THEMES.bold;
    const F = R.worldFont && R.isWorld(doc) ? R.worldFont(doc) : R.FONTS[doc.look.fonts === "auto" || !doc.look.fonts ? theme.fonts : doc.look.fonts] || R.FONTS.loud;
    const c = C(ctx, W, H, doc, null, 0, 1), u = c.u;
    ctx.save();
    let k = T.scenes.findIndex((s) => t >= s.start && t < s.start + s.dur);
    const inEnd = t >= T.endStart;
    if (inEnd) {
      const lt = t - T.endStart;
      if (lt < TR && T.scenes.length) { const [A] = off(W, H); const last = T.scenes.length - 1; drawScene(A.getContext("2d"), W, H, doc, T, last, T.scenes[last].dur, media, F); ctx.drawImage(A, 0, 0); ctx.globalAlpha = ease.inout(lt / TR); }
      endCard(ctx, W, H, doc, lt, F); ctx.globalAlpha = 1;
    } else {
      if (k < 0) k = 0;
      const sc = T.scenes[k], lt = t - sc.start, tr = sc.s.transition || "cut";
      const trDur = tr === "whip" ? 0.24 : tr === "flash" ? 0.26 : TR;
      if (k > 0 && lt < trDur && tr !== "cut") {
        const [A, B] = off(W, H), p = ease.inout(lt / trDur);
        drawScene(A.getContext("2d"), W, H, doc, T, k - 1, T.scenes[k - 1].dur + lt, media, F);
        drawScene(B.getContext("2d"), W, H, doc, T, k, lt, media, F);
        const isVid = (sc.s.visual || {}).type === "video" || (T.scenes[k - 1].s.visual || {}).type === "video";
        if (!isVid && R.worldTransition && R.isWorld(doc) && R.worldTransition(ctx, W, H, A, B, p, tr, doc)) { /* drawn */ }
        else if (tr === "fade") { ctx.drawImage(A, 0, 0); ctx.globalAlpha = p; ctx.drawImage(B, 0, 0); ctx.globalAlpha = 1; }
        else if (tr === "whip") {
          const ep = ease.expo(lt / trDur), streak = Math.sin(p * Math.PI);
          ctx.drawImage(A, -ep * W, 0);
          ctx.drawImage(B, (1 - ep) * W, 0);
          if (streak > 0.05) {
            ctx.save(); ctx.globalAlpha = streak * 0.34;
            const g = ctx.createLinearGradient((1 - ep) * W - W * 0.22, 0, (1 - ep) * W + W * 0.22, 0);
            g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(255,255,255,0.9)"); g.addColorStop(1, "rgba(255,255,255,0)");
            ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
          }
        }
        else if (tr === "flash") {
          const cutAt = 0.45, flash = Math.pow(Math.sin(p * Math.PI), 1.6);
          if (p < cutAt) { ctx.save(); const s = 1 + 0.08 * (p / cutAt); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.drawImage(A, -W / 2, -H / 2); ctx.restore(); }
          else { ctx.save(); const q = (p - cutAt) / (1 - cutAt), s = 1.07 - 0.07 * ease.out(q); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.drawImage(B, -W / 2, -H / 2); ctx.restore(); }
          ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = flash * 0.85; ctx.fillStyle = mix("#FFFFFF", c.L || "#FFE9C8", 0.35); ctx.fillRect(0, 0, W, H); ctx.restore();
        }
        else if (tr === "slide") { ctx.drawImage(A, -p * W, 0); ctx.drawImage(B, (1 - p) * W, 0); }
        else if (tr === "zoom") { ctx.save(); ctx.globalAlpha = 1 - p; ctx.translate(W / 2, H / 2); ctx.scale(1 + ease.expo(p) * 0.35, 1 + ease.expo(p) * 0.35); ctx.drawImage(A, -W / 2, -H / 2); ctx.restore(); ctx.save(); ctx.globalAlpha = p; ctx.translate(W / 2, H / 2); const s = 0.82 + 0.18 * ease.out(p); ctx.scale(s, s); ctx.drawImage(B, -W / 2, -H / 2); ctx.restore(); }
        else if (tr === "wipe") { ctx.drawImage(A, 0, 0);
          ctx.save(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(p * W * 1.6, 0); ctx.lineTo(p * W * 1.6 - W * 0.6, H); ctx.lineTo(0, H); ctx.closePath(); ctx.clip(); ctx.drawImage(B, 0, 0); ctx.restore();
          ctx.fillStyle = c.P; ctx.beginPath(); ctx.moveTo(p * W * 1.6, 0); ctx.lineTo(p * W * 1.6 + 26 * u, 0); ctx.lineTo(p * W * 1.6 - W * 0.6 + 26 * u, H); ctx.lineTo(p * W * 1.6 - W * 0.6, H); ctx.closePath(); ctx.fill(); }
        else ctx.drawImage(B, 0, 0);
      } else drawScene(ctx, W, H, doc, T, k, lt, media, F);
    }
    // story bars + logo bug
    if (doc.reel.bars !== false) {
      const n = T.scenes.length + 1, gap = 8 * u, bw = (W - 80 * u - gap * (n - 1)) / n;
      for (let j = 0; j < n; j++) {
        const s0 = j < T.scenes.length ? T.scenes[j].start : T.endStart, d = j < T.scenes.length ? T.scenes[j].dur : T.endDur;
        const p = clamp((t - s0) / d, 0, 1);
        ctx.fillStyle = "rgba(255,255,255,0.3)"; rr(ctx, 40 * u + j * (bw + gap), 40 * u, bw, 6 * u, 3 * u); ctx.fill();
        if (p > 0) { ctx.fillStyle = "#FFFFFF"; rr(ctx, 40 * u + j * (bw + gap), 40 * u, bw * p, 6 * u, 3 * u); ctx.fill(); }
      }
    }
    const hasVid = (doc.reel.scenes || []).some((s) => (s.visual || {}).type === "video");
    if (!inEnd && hasVid && doc.reel.letterbox !== false) {
      const mb = Math.round(22 * u);
      ctx.fillStyle = "rgba(4,4,6,0.92)";
      ctx.fillRect(0, 0, W, mb); ctx.fillRect(0, H - mb, W, mb);
    }
    if (!inEnd && !hasVid && c.logo && !(R.isWorld && R.isWorld(doc))) { ctx.save(); ctx.globalAlpha = 0.9; const s = (56 * u) / c.logo.height; ctx.drawImage(c.logo, 44 * u, 74 * u, Math.min(c.logo.width * s, 220 * u), Math.min(c.logo.width * s, 220 * u) * c.logo.height / c.logo.width); ctx.restore(); }
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, R.isWorld && R.isWorld(doc) ? "rgba(0,0,0,0.12)" : "rgba(0,0,0,0.24)"); ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    grain(c, 0.06);
    ctx.restore();
  };

  /* editorial SFX cues for any video or motion reel: [{t, kind}] */
  R.sfx = function (doc, T) {
    const out = [];
    if (doc.reel.style) {
      const used = new Set();
      for (const {s,start,dur} of T.scenes) {
        const action = [s.action,s.broll].join(" ");
        const kind = /pour|splash|rainfall/i.test(action) ? "pour" :
          /running|footstep|jogging|sprint/i.test(action) ? "steps" :
          /breeze|windy|mist|spray/i.test(action) ? "air" : null;
        if (kind && dur > 1.35 && !used.has(kind)) {
          out.push({t:start+.1,kind}); used.add(kind);
        }
      }
    }
    if (doc.reel.style && ["documentary","luxury","editorial","ugc"].includes(doc.reel.style)) {
      if(doc.reel.style === "editorial") out.push({t:T.endStart,kind:"paper"});
      return out;
    }
    (T.scenes || []).forEach((x, i) => {
      const tr = (x.s && x.s.transition) || "cut";
      if (i > 0 && tr !== "cut" && !(doc.reel.style && x.s.role === "twist_hero" && doc.reel.mood !== "none")) {
        const kind = tr === "flash" || (x.s && x.s.role === "twist_hero") ? "hit" : "whoosh";
        out.push({ t: +(Math.max(0, x.start - (kind === "whoosh" ? 0.14 : 0.02))).toFixed(2), kind });
      }
      if (x.s && x.s.role === "payoff") out.push({ t: +(x.start + 0.08).toFixed(2), kind: "pop" });
    });
    if (T.endStart) out.push({ t: +(T.endStart + 0.02).toFixed(2), kind: "hit" });
    return out;
  };

  /* a still of one scene for the timeline strip */
  R.sceneThumb = function (ctx, W, H, doc, T, k, media) {
    const sc = T.scenes[k]; if (!sc) return;
    const theme = R.THEMES[doc.look.theme] || R.THEMES.bold;
    const F = R.worldFont && R.isWorld(doc) ? R.worldFont(doc) : R.FONTS[doc.look.fonts === "auto" || !doc.look.fonts ? theme.fonts : doc.look.fonts] || R.FONTS.loud;
    drawScene(ctx, W, H, doc, T, k, sc.dur * 0.85, media || { videos: {} }, F);
  };

  // The camera, scrubber and live playback use the same in-point.
  R.videoTime = function (shot, elapsed, duration) {
    const visual = shot.s.visual || {};
    if (!Number.isFinite(visual.offset)) return elapsed % (duration || 999);
    const end = Math.max(0, Math.min(duration || Infinity, visual.offset + visual.available) - .06);
    const start = Math.max(0, Math.min(visual.offset, end - shot.dur));
    return Math.min(end, start + Math.max(0,elapsed));
  };

  /* one timeline for the editor, the exporter and the studio camera: scenes follow the voice */
  R.timeline = function (doc, audio, lead, endDur) {
    const sc = doc.reel.scenes, L = lead ?? 0.12, E = endDur ?? 3.2;
    const durs = sc.map((s, i) => s.dur || audio?.durs?.[i] || s.auto_seconds || (audio && audio.natural && audio.natural[i]) || Math.max(1.8, 0.44 * (s.vo || s.text || "").split(/\s+/).length + 0.8));
    let t = 0;
    const scenes = sc.map((s, i) => {
      const sceneLead = i === 0 ? L : 0;
      const same = (s.vo || "").trim() === (s.text || "").replace(/\*/g, "").trim();
      const words = same && audio?.voice ? (audio.voice.words[i] || []).map((w) => w - audio.voice.starts[i] + sceneLead) : null;
      const r = { s, start: t, dur: durs[i], words };
      t += durs[i]; return r;
    });
    return { scenes, endStart: t, endDur: E, total: t + E, bpm: (audio && audio.bpm) || 100 };
  };

  R._ = { fit, tokens, wrap, C, cover, contain, rr, arch, isCutout, grainLayer, clamp, ease, bubbles, subtitle };
  window.NKR = R;
})();
