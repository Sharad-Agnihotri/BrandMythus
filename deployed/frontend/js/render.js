/* Nukkad render engine - ONE canvas renderer for carousel slides and reel frames, so the preview is exactly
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
  /* Fits text into a box: shrinks until it fits. o = {x,y,w,h,family,weight,size,min,lh,color,em,emItalic,align,valign,caps,track,draw} */
  function fit(ctx, str, o) {
    const toks = tokens(str, o.caps);
    let size = o.size, lines, height;
    const font = (s) => `${o.emItalicAll ? "italic " : ""}${o.weight || 400} ${s}px ${o.family}${FALLBACK}`;
    const fontFor = (t) => (t.em && o.emItalic && !o.emItalicAll ? "italic " : "") + font(size);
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
          ctx.fillText(t.t, x, y + lh * 0.8);
          x += t.w;
        });
        y += lh;
      }
      ctx.letterSpacing = "0px";
    }
    return { top, height, bottom: top + height, size, lines: lines.length };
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

  R.ASPECTS = { "4:5": [1080, 1350], "1:1": [1080, 1080], "9:16": [1080, 1920] };

  /* draws one carousel slide; returns the image hit box (for drag-to-reposition) */
  R.slide = function (ctx, W, H, doc, slide, i, n) {
    const c = C(ctx, W, H, doc, slide, i, n);
    ctx.save(); ctx.clearRect(0, 0, W, H);
    try { (R.THEMES[slide.theme || doc.look.theme] || R.THEMES.bold).draw(c); } catch (e) { console.error(e); }
    ctx.restore();
    return c.hit;
  };

  // ================================================================== REEL
  const ease = { out: (t) => 1 - Math.pow(1 - t, 3), back: (t) => { const s = 1.7; t -= 1; return t * t * ((s + 1) * t + s) + 1; }, expo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)), inout: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) };
  const TR = 0.4;
  let offA = null, offB = null;
  function off(W, H) { if (!offA || offA.width !== W || offA.height !== H) { offA = document.createElement("canvas"); offB = document.createElement("canvas"); offA.width = offB.width = W; offA.height = offB.height = H; } return [offA, offB]; }

  function sceneBg(c, sc, k, lt, dur, media) {
    const { ctx, W, H } = c, v = sc.visual || { type: "color" };
    const cyc = [c.D, c.P, mix(c.D, c.P, 0.35), c.P, c.D];
    const base = cyc[k % cyc.length];
    let dark = lum(base) < 0.42, kind = "color";
    const a = v.asset && (c.doc.library || []).find((x) => x.id === v.asset);
    const el = a ? (a.video ? media.videos[a.id] : R.ready(a.url)) : null;
    if ((v.type === "image" || v.type === "video") && el && (a.video ? el.readyState >= 2 : true)) {
      const p = lt / Math.max(dur, 0.1), z = 1.06 + 0.1 * p;
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
      const f = Object.assign({ x: 0.5, y: 0.45 }, sc.focus || {});
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2 + (k % 2 ? -1 : 1) * W * 0.02 * p, -H / 2);
      if (a.video) { const vw = el.videoWidth, vh = el.videoHeight; const s = Math.max(W / vw, H / vh); ctx.drawImage(el, (W - vw * s) * f.x, (H - vh * s) * f.y, vw * s, vh * s); }
      else if (isCutout(el)) { const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, c.P); g.addColorStop(1, mix(c.P, "#000", 0.5)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); contain(ctx, el, W / 2, H * 0.42, W * 0.8, H * 0.5, true); }
      else cover(ctx, el, 0, 0, W, H, f);
      ctx.restore();
      const g = ctx.createLinearGradient(0, H * 0.35, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.78)"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      return { fg: "#FFFFFF", em: accentOn("#111", c.P, c.L, c.D), pos: "low" };
    }
    if (v.type === "product" && el) {
      const g = ctx.createLinearGradient(0, 0, W * 0.3, H); g.addColorStop(0, c.P); g.addColorStop(1, mix(c.P, "#000", 0.42)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const gl = ctx.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, W * 0.6); gl.addColorStop(0, "rgba(255,255,255,0.28)"); gl.addColorStop(1, "rgba(255,255,255,0)"); ctx.fillStyle = gl; ctx.fillRect(0, 0, W, H);
      const pin = ease.back(Math.min(1, lt / 0.6)), bob = Math.sin(lt * 2.2) * H * 0.008;
      if (isCutout(el)) contain(ctx, el, W / 2, H * 0.4 + bob, W * 0.78, H * 0.46, true, 0.82 + 0.18 * pin);
      else { const w = W * 0.7 * (0.85 + 0.15 * pin), h = w * 1.2; ctx.save(); ctx.shadowColor = "rgba(0,0,0,.4)"; ctx.shadowBlur = 60; rr(ctx, (W - w) / 2, H * 0.4 - h / 2 + bob, w, h, W * 0.04); ctx.clip(); cover(ctx, el, (W - w) / 2, H * 0.4 - h / 2 + bob, w, h); ctx.restore(); }
      const fg = ink(c.P);
      return { fg, em: accentOn(c.P, c.D, c.L, c.P) === fg ? fg : accentOn(c.P, c.D, c.L, c.P), pos: "low" };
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
    const { ctx, W, H, u } = c;
    const text = sc.text || "";
    const toks = tokens(text, F.caps);
    if (!toks.length) return;
    const pos = look.pos;
    const box = pos === "low" ? { x: 70 * u, y: H * 0.6, w: W - 140 * u, h: H * 0.28 } : { x: 80 * u, y: H * 0.24, w: W - 160 * u, h: H * 0.52 };
    const lay = fit(ctx, text, { x: box.x, y: box.y, w: box.w, h: box.h, family: F.head, weight: F.hw, caps: F.caps, size: (pos === "low" ? 110 : 150) * u, min: 50 * u, lh: F.caps ? 1.02 : 1.08, track: F.tight, draw: false, valign: pos === "low" ? "bottom" : "middle", align: "center" });
    const size = lay.size, lh = size * (F.caps ? 1.02 : 1.08);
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
      let x = box.x + (box.w - l.w) / 2 - sp;
      const lineIn = anim === "slide" ? ease.out(clamp((lt - 0.08 - li * 0.14) / 0.45, 0, 1)) : 1;
      for (const t of l.toks) {
        x += t.glue ? 0 : sp;
        const t0 = times[w] ?? 0, age = lt - t0; w++;
        let a = 1, s = 1, dy = 0, txt = t.t;
        if (anim === "pop") { if (age < 0) { x += t.w; continue; } const p = clamp(age / 0.22, 0, 1); s = 0.6 + 0.4 * ease.back(p); a = clamp(age / 0.1, 0, 1); }
        if (anim === "slide") { dy = (1 - lineIn) * lh * 0.9; a = lineIn; }
        if (anim === "type") { if (charBudget <= 0) { x += t.w; continue; } if (charBudget < txt.length) txt = txt.slice(0, charBudget); charBudget -= txt.length + 1; }
        const active = anim === "pop" && age >= 0 && age < 0.45 && w === times.filter((tt) => tt <= lt).length;
        ctx.save(); ctx.globalAlpha *= a;
        ctx.translate(x + t.w / 2, y + lh * 0.55 + dy); ctx.scale(s, s); ctx.translate(-(x + t.w / 2), -(y + lh * 0.55 + dy));
        if (active && look.karaoke) { ctx.fillStyle = look.em; rr(ctx, x - size * 0.08, y + lh * 0.06 + dy, t.w + size * 0.16, lh * 0.9, size * 0.14); ctx.fill(); ctx.fillStyle = ink(look.em); }
        else ctx.fillStyle = t.em ? look.em : look.fg;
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
    const look = sceneBg(c, sc.s, k, lt, sc.dur, media);
    look.karaoke = doc.reel.captions !== false;
    kinetic(c, sc.s, lt, sc.dur, sc.words, look, F);
    if (doc.reel.subs) subtitle(c, sc.s, lt, F);
  }

  function endCard(ctx, W, H, doc, lt, F) {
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
    const F = R.FONTS[doc.look.fonts === "auto" || !doc.look.fonts ? theme.fonts : doc.look.fonts] || R.FONTS.loud;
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
      if (k > 0 && lt < TR && tr !== "cut") {
        const [A, B] = off(W, H), p = ease.inout(lt / TR);
        drawScene(A.getContext("2d"), W, H, doc, T, k - 1, T.scenes[k - 1].dur + lt, media, F);
        drawScene(B.getContext("2d"), W, H, doc, T, k, lt, media, F);
        if (tr === "fade") { ctx.drawImage(A, 0, 0); ctx.globalAlpha = p; ctx.drawImage(B, 0, 0); ctx.globalAlpha = 1; }
        else if (tr === "slide") { ctx.drawImage(A, -p * W, 0); ctx.drawImage(B, (1 - p) * W, 0); }
        else if (tr === "zoom") { ctx.save(); ctx.globalAlpha = 1 - p; ctx.translate(W / 2, H / 2); ctx.scale(1 + p * 0.35, 1 + p * 0.35); ctx.drawImage(A, -W / 2, -H / 2); ctx.restore(); ctx.save(); ctx.globalAlpha = p; ctx.translate(W / 2, H / 2); const s = 0.8 + 0.2 * p; ctx.scale(s, s); ctx.drawImage(B, -W / 2, -H / 2); ctx.restore(); }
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
    if (!inEnd && c.logo) { ctx.save(); ctx.globalAlpha = 0.9; const s = (56 * u) / c.logo.height; ctx.drawImage(c.logo, 44 * u, 74 * u, Math.min(c.logo.width * s, 220 * u), Math.min(c.logo.width * s, 220 * u) * c.logo.height / c.logo.width); ctx.restore(); }
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.32)"); ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    grain(c, 0.06);
    ctx.restore();
  };

  /* a still of one scene for the timeline strip */
  R.sceneThumb = function (ctx, W, H, doc, T, k, media) {
    const sc = T.scenes[k]; if (!sc) return;
    const theme = R.THEMES[doc.look.theme] || R.THEMES.bold;
    const F = R.FONTS[doc.look.fonts === "auto" || !doc.look.fonts ? theme.fonts : doc.look.fonts] || R.FONTS.loud;
    drawScene(ctx, W, H, doc, T, k, sc.dur * 0.85, media || { videos: {} }, F);
  };

  window.NKR = R;
})();
