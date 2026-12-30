/* Nukkad Edit Room - the client edits the campaign like an agency would: choose the look, change any word or
   picture, cut the reel on a timeline, then download PNG / ZIP / MP4. Rendering lives in render.js (NKR). */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const RUN = new URLSearchParams(location.search).get("run");
  const LEAD = 0.12, END_DUR = 3.2;

  const S = { set: "carousel", doc: null, voices: {}, stockVideo: false, tab: "carousel", cur: 0, scene: 0, audio: null, T: null,
              t: 0, playing: false, media: { videos: {} }, bufs: {}, pick: null };

  // ------------------------------------------------------------------ api
  async function api(path, opts = {}) {
    const r = await fetch(path, Object.assign({ headers: opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {} }, opts));
    if (!r.ok) { let m = "Something went wrong"; try { m = (await r.json()).detail || m; } catch (e) {} throw new Error(m); }
    return r.json();
  }
  const post = (p, body) => api(p, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) });

  function toast(msg, ms = 2600) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), ms); }

  let saveH = null;
  function save() {
    $("#saveState").textContent = "Saving…";
    clearTimeout(saveH);
    saveH = setTimeout(async () => {
      try { await api(`/api/runs/${RUN}/editor`, { method: "PUT", body: JSON.stringify(S.doc), headers: { "Content-Type": "application/json" } }); $("#saveState").textContent = "Saved"; }
      catch (e) { $("#saveState").textContent = "Not saved"; }
    }, 900);
  }

  // the canvas edits one set at a time: the carousel, or the campaign's single posts (each with its own style)
  const items = () => S.doc[S.set] || S.doc.carousel;
  const asset = (id) => (S.doc.library || []).find((a) => a.id === id);
  const uid = (p) => p + Math.random().toString(36).slice(2, 8);
  async function preload() { await Promise.all((S.doc.library || []).filter((a) => !a.video).map((a) => NKR.image(a.url)).concat([NKR.image(S.doc.brand.logo)])); }

  // ================================================================== init
  async function init() {
    if (!RUN) { document.body.innerHTML = `<p style="padding:40px">Open a campaign first: <a href="studio.html" style="text-decoration:underline">start one here</a>.</p>`; return; }
    let data;
    try { data = await api(`/api/runs/${RUN}/editor`); } catch (e) { toast("Couldn't open this campaign"); return; }
    S.doc = data.doc; S.voices = data.voices; S.stockVideo = data.stock_video;
    $("#brandName").textContent = S.doc.brand.name;
    document.title = `${S.doc.brand.name} · Nukkad Edit Room`;
    try { const run = await api(`/api/runs/${RUN}`); $("#ideaName").textContent = `${run.kit.idea.name} — “${run.kit.idea.line}”`; } catch (e) {}
    await Promise.all(Object.keys(NKR.FONTS).map(NKR.loadFonts));
    await preload();
    buildLook(); bindTop(); bindCarousel(); bindReel(); bindDrawer();
    renderAll();
    $("#saveState").textContent = "Saved";
    if (S.doc.needs_copy) writeCarousel("", 7, true);
    else fillWanted();
    requestAudio();
    const qs = new URLSearchParams(location.search);
    if (qs.get("set") === "posts" && S.doc.posts) { setSet("posts"); go(+qs.get("i") || 0); }
    if (qs.get("tab") === "reel") setTab("reel");
  }

  // ================================================================== look (left panel)
  const PRESETS = [
    ["Haldi", ["#E3A72F", "#1B1712", "#F4EDE1"]], ["Neel", ["#3E5BA9", "#0F1420", "#EEF0F6"]], ["Rani", ["#D63C6B", "#1A0F14", "#FBEFF3"]],
    ["Mehendi", ["#5E7D3A", "#141A10", "#F1F3EA"]], ["Chai", ["#B5703C", "#21160F", "#F6EDE3"]], ["Mono", ["#EDEDED", "#0E0E0E", "#FAFAFA"]],
  ];
  function buildLook() {
    $("#themes").innerHTML = Object.entries(NKR.THEMES).map(([k, t]) => `<button class="th" data-th="${k}" title="${esc(t.note)}"><canvas width="216" height="270"></canvas><span>${t.name}</span></button>`).join("");
    $("#themes").onclick = (e) => {
      const b = e.target.closest("[data-th]"); if (!b) return;
      if (S.set === "posts") items()[S.cur].theme = b.dataset.th; else S.doc.look.theme = b.dataset.th;
      changed("look");
    };
    $("#fonts").innerHTML = `<button data-f="auto">Auto</button>` + Object.entries(NKR.FONTS).map(([k, f]) => `<button data-f="${k}" style="font-family:${f.head.replace(/"/g, "'")};font-weight:${f.hw}">${f.name}</button>`).join("");
    $("#fonts").onclick = (e) => { const b = e.target.closest("[data-f]"); if (!b) return; S.doc.look.fonts = b.dataset.f; changed("look"); };
    const pals = [["Brand", S.doc.brand.colors]];
    if ((S.doc.brand.logo_colors || []).length >= 2) { const lc = S.doc.brand.logo_colors; pals.push(["Logo", [lc[0], NKR.color.lum(lc[1]) < 0.3 ? lc[1] : "#121212", "#F6F3EE"]]); }
    S.pals = pals.concat(PRESETS);
    $("#pals").innerHTML = S.pals.map(([n, p], i) => `<button class="pal" data-p="${i}" title="${n}">${p.map((c) => `<i style="background:${c}"></i>`).join("")}<b>${n}</b></button>`).join("");
    $("#pals").onclick = (e) => { const b = e.target.closest("[data-p]"); if (!b) return; S.doc.look.palette = [...S.pals[+b.dataset.p][1]]; changed("look"); };
    $$("#swatches input").forEach((inp) => inp.addEventListener("input", () => { S.doc.look.palette[+inp.dataset.sw] = inp.value; changed("look", true); }));
    $("#aspects").onclick = (e) => { const b = e.target.closest("[data-a]"); if (!b) return; S.doc.look.aspect = b.dataset.a; changed("look"); };
    $("#raspects").onclick = (e) => { const b = e.target.closest("[data-a]"); if (!b) return; S.doc.reel.aspect = b.dataset.a; sizeReel(); changed("reel"); };
  }
  function syncLook() {
    const curTheme = S.set === "posts" ? ((items()[S.cur] || {}).theme || S.doc.look.theme) : S.doc.look.theme;
    $$("#themes .th").forEach((b) => b.classList.toggle("on", b.dataset.th === curTheme));
    $$("#fonts button").forEach((b) => b.classList.toggle("on", b.dataset.f === (S.doc.look.fonts || "auto")));
    $$("#pals .pal").forEach((b) => b.classList.toggle("on", JSON.stringify(S.pals[+b.dataset.p][1]) === JSON.stringify(S.doc.look.palette)));
    $$("#swatches input").forEach((inp) => { inp.value = S.doc.look.palette[+inp.dataset.sw]; });
    $$("#aspects button").forEach((b) => b.classList.toggle("on", b.dataset.a === S.doc.look.aspect));
    $$("#raspects button").forEach((b) => b.classList.toggle("on", b.dataset.a === S.doc.reel.aspect));
  }
  let thumbsH = null;
  function drawThemeThumbs() {
    clearTimeout(thumbsH);
    thumbsH = setTimeout(() => {
      const s = items()[S.cur] || items()[0];
      $$("#themes .th canvas").forEach((cv) => {
        const k = cv.parentElement.dataset.th;
        const [AW, AH] = NKR.ASPECTS[S.doc.look.aspect]; cv.height = Math.round(216 * AH / AW);
        const d = Object.assign({}, S.doc, { look: Object.assign({}, S.doc.look, { theme: k }) });
        NKR.slide(cv.getContext("2d"), 216, cv.height, d, Object.assign({}, s, { theme: k }), S.cur, items().length);
      });
    }, 120);
  }

  let rq = 0;
  function changed(what, quiet) {
    if (what === "look") { syncLook(); drawThemeThumbs(); }
    cancelAnimationFrame(rq);
    rq = requestAnimationFrame(() => { renderSlide(); if (!quiet) renderStrip(); else renderStripOne(S.cur); if (S.tab === "reel") { drawReel(); renderTimeline(); } });
    save();
  }
  function renderAll() { syncLook(); drawThemeThumbs(); renderSlide(); renderStrip(); inspect(); sizeReel(); $("#realBar").hidden = !!(S.doc.brand.product || S.doc.brand.cutout); }

  // ================================================================== top bar
  function setTab(tab) {
    S.tab = tab;
    document.body.dataset.tab = tab;
    $$(".et-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    $("#vCarousel").hidden = tab !== "carousel"; $("#vReel").hidden = tab !== "reel";
    $$("[data-only]").forEach((el) => { el.hidden = el.dataset.only !== tab; });
    if (tab !== "reel") pause();
    inspect();
    if (tab === "reel") { sizeReel(); drawReel(); renderTimeline(); }
  }
  function bindTop() {
    $$(".et-tabs button").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
    // phones: Edit / Look panels under the pinned preview
    document.body.dataset.mp = "edit";
    $("#mtabs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-mp]"); if (!b) return;
      document.body.dataset.mp = b.dataset.mp;
      $$("#mtabs button").forEach((x) => x.classList.toggle("on", x === b));
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    $("#dlBtn").onclick = (e) => { e.stopPropagation(); $("#dlMenu").hidden = !$("#dlMenu").hidden; };
    document.addEventListener("click", () => { $("#dlMenu").hidden = true; });
    $("#dlMenu").onclick = (e) => {
      const b = e.target.closest("[data-dl]"); if (!b) return;
      ({ slide: () => downloadSlide(S.cur), zip: downloadZip, caption: copyCaption, reel: () => { setTab("reel"); exportReel(); } })[b.dataset.dl]();
    };
  }

  // ================================================================== carousel
  const slideCv = () => $("#slideCv");
  function size() { const [W, H] = NKR.ASPECTS[S.doc.look.aspect] || NKR.ASPECTS["4:5"]; return [W, H]; }
  let hit = null;
  function renderSlide() {
    const cv = slideCv(), [W, H] = size();
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    S.cur = clamp(S.cur, 0, items().length - 1);
    hit = NKR.slide(cv.getContext("2d"), W, H, S.doc, items()[S.cur], S.cur, items().length);
    cv.classList.toggle("grab", !!hit);
  }
  function renderStrip() {
    const [W, H] = size(), tw = 168, th = Math.round(tw * H / W);
    $("#strip").innerHTML = items().map((s, i) => `<div class="sl ${i === S.cur ? "on" : ""}" draggable="true" data-i="${i}"><canvas width="${tw}" height="${th}"></canvas><i>${i + 1}</i></div>`).join("") + `<button class="sl-add" id="addSlide" title="Add a slide">+</button>`;
    $$("#strip canvas").forEach((cv, i) => NKR.slide(cv.getContext("2d"), tw, th, S.doc, items()[i], i, items().length));
    $("#addSlide").onclick = () => { const s = { id: uid("s"), kind: "point", kicker: "", title: "New *slide*", body: "", img: null, focus: { x: 0.5, y: 0.45, zoom: 1 }, logo: true };
      if (S.set === "posts") Object.assign(s, { single: true, theme: (items()[S.cur] || {}).theme, caption: "", title: "New *post*" }); items().splice(S.cur + 1, 0, s); S.cur++; changed(); inspect(); };
  }
  function renderStripOne(i) {
    const cv = $$("#strip canvas")[i]; if (!cv) return;
    NKR.slide(cv.getContext("2d"), cv.width, cv.height, S.doc, items()[i], i, items().length);
  }
  function setSet(set) {
    if (!S.doc[set]) return;
    S.set = set; S.cur = 0;
    $$("#setSw button").forEach((b) => b.classList.toggle("on", b.dataset.set === set));
    $("#askForm").hidden = set !== "carousel";
    $("#dlZipName") && ($("#dlZipName").textContent = set === "posts" ? "All posts" : "Whole carousel");
    syncLook(); drawThemeThumbs(); renderSlide(); renderStrip(); inspect();
  }
  function go(i) { S.cur = clamp(i, 0, items().length - 1); renderSlide(); $$("#strip .sl").forEach((el) => el.classList.toggle("on", +el.dataset.i === S.cur)); drawThemeThumbs(); inspect(); }

  function bindCarousel() {
    $("#setSw").hidden = !(S.doc.posts && S.doc.posts.length);
    $("#setSw").onclick = (e) => { const b = e.target.closest("[data-set]"); if (b) setSet(b.dataset.set); };
    $("#prev").onclick = () => go(S.cur - 1); $("#next").onclick = () => go(S.cur + 1);
    document.addEventListener("keydown", (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || !$("#drawer").hidden) return;
      if (S.tab === "carousel" && e.key === "ArrowRight") go(S.cur + 1);
      if (S.tab === "carousel" && e.key === "ArrowLeft") go(S.cur - 1);
      if (S.tab === "reel" && e.code === "Space") { e.preventDefault(); toggle(); }
    });
    // strip: select + drag to reorder
    let from = null;
    $("#strip").addEventListener("click", (e) => { const el = e.target.closest(".sl"); if (el) go(+el.dataset.i); });
    $("#strip").addEventListener("dragstart", (e) => { const el = e.target.closest(".sl"); if (!el) return; from = +el.dataset.i; el.classList.add("drag"); });
    $("#strip").addEventListener("dragover", (e) => { e.preventDefault(); $$("#strip .sl").forEach((x) => x.classList.remove("over")); const el = e.target.closest(".sl"); if (el) el.classList.add("over"); });
    $("#strip").addEventListener("drop", (e) => { e.preventDefault(); const el = e.target.closest(".sl"); if (el == null || from == null) return; const to = +el.dataset.i; const [m] = items().splice(from, 1); items().splice(to, 0, m); S.cur = to; from = null; changed(); inspect(); });
    $("#strip").addEventListener("dragend", () => { $$("#strip .sl").forEach((x) => x.classList.remove("drag", "over")); });
    // drag the picture inside the slide
    const cv = slideCv(); let drag = null;
    cv.addEventListener("pointerdown", (e) => {
      if (!hit) return; const r = cv.getBoundingClientRect(), k = cv.width / r.width;
      const x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
      if (x < hit.x || x > hit.x + hit.w || y < hit.y || y > hit.y + hit.h) return;
      const s = items()[S.cur]; s.focus = s.focus || { x: 0.5, y: 0.45, zoom: 1 };
      drag = { x: e.clientX, y: e.clientY, fx: s.focus.x, fy: s.focus.y, k, w: hit.w, h: hit.h }; cv.setPointerCapture(e.pointerId); cv.classList.add("grabbing");
    });
    cv.addEventListener("pointermove", (e) => {
      if (!drag) return; const s = items()[S.cur];
      s.focus.x = clamp(drag.fx - ((e.clientX - drag.x) * drag.k) / drag.w * 1.4, 0, 1);
      s.focus.y = clamp(drag.fy - ((e.clientY - drag.y) * drag.k) / drag.h * 1.4, 0, 1);
      renderSlide();
    });
    cv.addEventListener("pointerup", () => { if (drag) { drag = null; cv.classList.remove("grabbing"); renderStripOne(S.cur); save(); } });
    cv.addEventListener("wheel", (e) => { if (!hit) return; e.preventDefault(); const s = items()[S.cur]; s.focus = s.focus || { x: 0.5, y: 0.45, zoom: 1 }; s.focus.zoom = clamp((s.focus.zoom || 1) * (e.deltaY < 0 ? 1.05 : 0.95), 0.5, 3); renderSlide(); save(); const z = $("#zoomR"); if (z) z.value = s.focus.zoom; }, { passive: false });
    $("#askForm").onsubmit = (e) => { e.preventDefault(); writeCarousel($("#askInput").value.trim(), +$("#askN").value); };
    $("#addProduct").onclick = () => openDrawer({ type: "product" }, "up");
  }

  async function writeCarousel(direction, n, first) {
    $("#writing").hidden = false; $("#writing").lastChild.textContent = first ? "Writing your carousel…" : "Writing a new carousel…";
    try {
      const r = await post(`/api/runs/${RUN}/editor/carousel`, { direction, slides: n || 7 });
      S.doc.library = (S.doc.library || []).concat(r.library_add || []);
      await preload();
      S.doc.carousel = r.slides; S.doc.caption = r.caption || S.doc.caption; S.doc.hashtags = r.hashtags?.length ? r.hashtags : S.doc.hashtags;
      S.doc.scene_prompts = r.scenes || []; S.doc.queries = r.queries || S.doc.queries; S.doc.needs_copy = false;
      S.cur = 0; changed(); inspect();
      if (!r.ok) toast("Our writers were busy - this one is built from your campaign. Try again in a minute for a fresh one.", 4200);
      fillWanted();
    } catch (e) { toast(e.message); }
    $("#writing").hidden = true;
  }

  /* slides that want a photo get one: AI photos of moments from the story, shot one after another */
  let filling = false;
  async function fillWanted() {
    if (filling) return; filling = true;
    const prompts = [...(S.doc.scene_prompts || [])];
    try {
      const waiting = () => S.doc.carousel.some((s) => s.wants === "photo" && !s.img) || S.doc.reel.scenes.some((x) => x.wants === "photo");
      while (waiting() && prompts.length) {
        const p = prompts.shift();
        $("#writing").hidden = false; $("#writing").lastChild.textContent = "Shooting photos for your slides…";
        let a = await post("/api/library/ai", { prompt: p, aspect: S.doc.look.aspect === "9:16" ? "9:16" : "4:5" });
        if (a.error) { await new Promise((r) => setTimeout(r, (a.wait || 45) * 1000)); a = await post("/api/library/ai", { prompt: p, aspect: "4:5" }); }
        if (a.error) break;
        S.doc.library.push(a); await NKR.image(a.url);
        const s = S.doc.carousel.find((x) => x.wants === "photo" && !x.img);
        if (s) { s.img = a.id; delete s.wants; }
        S.doc.reel.scenes.filter((x) => x.wants === "photo").forEach((x) => { x.visual = { type: "image", asset: a.id }; delete x.wants; });
        changed();
      }
      S.doc.scene_prompts = prompts;
    } catch (e) {}
    $("#writing").hidden = true; filling = false;
  }

  // ------------------------------------------------------------------ downloads
  function fileBase() { return (S.doc.brand.name || "nukkad").toLowerCase().replace(/[^a-z0-9]+/g, "-"); }
  function slideBlob(i) {
    return new Promise((res) => { const [W, H] = size(); const cv = document.createElement("canvas"); cv.width = W; cv.height = H; NKR.slide(cv.getContext("2d"), W, H, S.doc, items()[i], i, items().length); cv.toBlob(res, "image/png"); });
  }
  function saveBlob(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
  async function downloadSlide(i) { saveBlob(await slideBlob(i), `${fileBase()}-slide-${String(i + 1).padStart(2, "0")}.png`); toast("Slide downloaded"); }
  function captionText() {
    if (S.set === "posts") return items().map((p, i) => `Post ${i + 1}\n${p.caption || ""}`).join("\n\n") + `\n\n${(S.doc.hashtags || []).join(" ")}`;
    return `${S.doc.caption || ""}\n\n${(S.doc.hashtags || []).join(" ")}`.trim();
  }
  async function downloadZip() {
    if (!window.JSZip) { toast("ZIP needs an internet connection - downloading slides one by one"); for (let i = 0; i < items().length; i++) await downloadSlide(i); return; }
    toast("Packing your carousel…");
    const zip = new JSZip();
    for (let i = 0; i < items().length; i++) zip.file(`${String(i + 1).padStart(2, "0")}.png`, await slideBlob(i));
    zip.file("caption.txt", captionText());
    saveBlob(await zip.generateAsync({ type: "blob" }), `${fileBase()}-${S.set === "posts" ? "posts" : "carousel"}.zip`); toast("Carousel downloaded - post the slides in order");
  }
  function copyCaption() { navigator.clipboard.writeText(captionText()).then(() => toast("Caption copied")); }

  // ================================================================== inspector (right panel)
  function inspect() { if (!S.doc) return; S.tab === "carousel" ? inspectSlide() : inspectScene(); }
  const KINDS = [["cover", "Hook"], ["point", "Story beat"], ["stat", "Big number"], ["quote", "Quote"], ["chat", "Chat"], ["product", "Product"], ["cta", "Call to action"]];
  const REWRITES = [["Punchier", "Make it punchier and more surprising"], ["Funnier", "Make it funnier - a real joke, not a pun"], ["Shorter", "Cut it to half the words"],
    ["Hinglish", "Rewrite in natural Hinglish (Roman letters)"], ["Hindi", "Rewrite in simple Hindi (Devanagari)"], ["English", "Rewrite in simple English"], ["New angle", "Try a completely different angle on the same idea"]];

  function inspectSlide() {
    const s = items()[S.cur]; if (!s) return;
    const a = asset(s.img);
    $("#inspector").innerHTML = `
      <div class="ins-h"><h2>Slide ${S.cur + 1}</h2><span class="mono">${items().length} slides</span></div>
      <label class="fld"><span>What this slide does</span><select id="iKind">${KINDS.map(([k, n]) => `<option value="${k}" ${k === s.kind ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label class="fld"><span>Small line on top</span><input type="text" id="iKicker" value="${esc(s.kicker)}" maxlength="40"></label>
      <label class="fld"><span>Big text <em class="dim">*word* = highlight</em></span><textarea id="iTitle" rows="2">${esc(s.title)}</textarea></label>
      <label class="fld"><span>${s.kind === "chat" ? "More chat lines (Name: text)" : "Supporting line"}</span><textarea id="iBody" rows="2">${esc(s.body)}</textarea></label>
      <div class="ai-row" id="aiRow">${REWRITES.map(([n, i]) => `<button data-rw="${esc(i)}">${n}</button>`).join("")}</div>
      <div class="sec">Picture</div>
      <div class="pic"><div class="th-img ${a && a.kind === "cutout" ? "cut" : ""}" style="${a ? `background-image:url('${a.url}')` : ""}"></div>
        <div class="acts"><button class="b b-sm" id="iPick">${a ? "Change picture" : "Add a picture"}</button>${a ? `<button class="b b-sm b-ghost" id="iNoPic">No picture</button>` : ""}</div></div>
      ${a ? `<div class="rng">Zoom <input type="range" id="zoomR" min="0.5" max="3" step="0.01" value="${(s.focus && s.focus.zoom) || 1}"></div><p class="hint">Drag the picture on the slide to move it · scroll to zoom</p>` : ""}
      <label class="tog">Show logo / brand name <input type="checkbox" id="iLogo" ${s.logo !== false ? "checked" : ""}></label>
      <div class="row-acts">
        <button class="b b-sm" id="iDup">Duplicate</button>
        <button class="b b-sm" id="iDel" ${items().length < 2 ? "disabled" : ""}>Delete</button>
        <button class="b b-sm" id="iPng">Download PNG</button>
      </div>
      <div class="sec">${S.set === "posts" ? "Caption for this post" : "Caption"}</div>
      <label class="fld"><textarea id="iCap" rows="4">${esc(S.set === "posts" ? (s.caption || "") : S.doc.caption)}</textarea></label>
      ${S.set === "posts" ? `<label class="fld"><span>Button text</span><input type="text" id="iCta" value="${esc(s.cta || "")}" maxlength="24"></label>` : ""}
      <label class="fld"><span>Hashtags</span><input type="text" id="iTags" value="${esc((S.doc.hashtags || []).join(" "))}"></label>
      <div class="row-acts"><button class="b b-sm" id="iCopy">Copy caption</button></div>`;
    const up = (k, v) => { s[k] = v; changed(null, true); };
    $("#iKind").onchange = (e) => { s.kind = e.target.value; changed(); };
    $("#iKicker").oninput = (e) => up("kicker", e.target.value);
    $("#iTitle").oninput = (e) => up("title", e.target.value);
    $("#iBody").oninput = (e) => up("body", e.target.value);
    $("#iLogo").onchange = (e) => up("logo", e.target.checked);
    $("#iPick").onclick = () => openDrawer({ type: "slide", i: S.cur });
    if ($("#iNoPic")) $("#iNoPic").onclick = () => { s.img = null; changed(); inspect(); };
    if ($("#zoomR")) $("#zoomR").oninput = (e) => { s.focus = s.focus || { x: 0.5, y: 0.45 }; s.focus.zoom = +e.target.value; changed(null, true); };
    $("#iDup").onclick = () => { items().splice(S.cur + 1, 0, JSON.parse(JSON.stringify(Object.assign({}, s, { id: uid("s") })))); S.cur++; changed(); inspect(); };
    $("#iDel").onclick = () => { items().splice(S.cur, 1); S.cur = Math.max(0, S.cur - 1); changed(); inspect(); };
    $("#iPng").onclick = () => downloadSlide(S.cur);
    $("#iCap").oninput = (e) => { if (S.set === "posts") s.caption = e.target.value; else S.doc.caption = e.target.value; save(); };
    if ($("#iCta")) $("#iCta").oninput = (e) => up("cta", e.target.value);
    $("#iTags").oninput = (e) => { S.doc.hashtags = e.target.value.split(/\s+/).filter(Boolean); save(); };
    $("#iCopy").onclick = copyCaption;
    $("#aiRow").onclick = async (e) => {
      const b = e.target.closest("[data-rw]"); if (!b) return;
      b.classList.add("busy"); const old = b.textContent; b.textContent = "Writing…";
      try {
        const piece = { kicker: s.kicker || "", title: s.title, body: s.body || "" };
        const r = await post(`/api/runs/${RUN}/editor/rewrite`, { piece, instruction: b.dataset.rw });
        Object.assign(s, r); changed(); inspect();
      } catch (err) { toast(err.message); b.classList.remove("busy"); b.textContent = old; }
    };
  }

  // ================================================================== reel
  const reelCv = () => $("#reelCv");
  function reelSize() { const a = S.doc.reel.aspect || "9:16"; return { "9:16": [1080, 1920], "4:5": [1080, 1350], "1:1": [1080, 1080] }[a]; }
  function sizeReel() { const cv = reelCv(), [W, H] = reelSize(); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } }

  function timeline() {
    const sc = S.doc.reel.scenes, A = S.audio;
    const durs = sc.map((s, i) => s.dur || (A && A.natural[i]) || Math.max(1.5, 0.38 * (s.vo || s.text || "").split(/\s+/).length + 0.7));
    let t = 0;
    const scenes = sc.map((s, i) => {
      const words = A && A.voice && A._key === audioKey() ? (A.voice.words[i] || []).map((w) => w - A.voice.starts[i] + LEAD) : null;
      const r = { s, start: t, dur: durs[i], words: s.vo && s.vo.trim() === (s.text || "").replace(/\*/g, "").trim() ? words : null };
      t += durs[i]; return r;
    });
    return { scenes, endStart: t, endDur: END_DUR, total: t + END_DUR };
  }
  function drawReel() {
    if (!S.doc) return; sizeReel(); S.T = timeline();
    const cv = reelCv();
    NKR.reel(cv.getContext("2d"), cv.width, cv.height, S.doc, S.T, clamp(S.t, 0, S.T.total - 0.001), S.media);
    $("#tc").textContent = `${fmt(S.t)} / ${fmt(S.T.total)}`;
    const ph = $("#playhead"); if (ph && S.pps) ph.style.left = `${18 + S.t * S.pps}px`;
  }
  const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

  function renderTimeline() {
    if (!S.doc) return;
    S.T = timeline();
    const W = $("#tlScroll").clientWidth - 36;
    S.pps = Math.max(46, W / S.T.total);
    const px = (t) => t * S.pps;
    $("#tlIn").style.width = `${px(S.T.total) + 36}px`;
    let ticks = ""; for (let s = 0; s <= S.T.total; s += S.T.total > 40 ? 5 : S.T.total > 18 ? 2 : 1) ticks += `<i style="left:${px(s)}px">${s}s</i>`;
    $("#ruler").innerHTML = ticks;
    $("#tlScenes").innerHTML = S.T.scenes.map((x, i) => `<div class="scn ${i === S.scene ? "on" : ""}" draggable="true" data-k="${i}" style="left:${px(x.start)}px;width:${px(x.dur) - 4}px"><canvas width="90" height="160"></canvas><p>${esc(x.s.text)}</p><span class="hdl" data-h="${i}"></span></div>`).join("")
      + `<div class="scn end" style="left:${px(S.T.endStart)}px;width:${px(S.T.endDur) - 4}px" data-k="end"><p>End card · ${esc(S.doc.reel.end.line)}</p></div>`;
    const A = S.audio;
    $("#tlVoice").innerHTML = `<span class="lane">Voice</span>` + (A && A.voice && A._key === audioKey() ? S.T.scenes.map((x, i) => { const len = Math.min((A.voice.starts[i + 1] ?? A.voice.duration) - A.voice.starts[i], x.dur); return `<div class="vseg" style="left:${px(x.start + LEAD)}px;width:${Math.max(4, px(len) - 6)}px"></div>`; }).join("") : "");
    $("#tlMusic").innerHTML = `<span class="lane">Music</span>` + (S.doc.reel.mood !== "none" ? `<div class="mseg" style="left:0;width:${px(S.T.total)}px"><span>${S.doc.reel.mood}</span></div>` : "");
    $$("#tlScenes canvas").forEach((cv, i) => NKR.sceneThumb(cv.getContext("2d"), 90, 160, S.doc, S.T, i, S.media));
    drawReel();
  }

  function bindReel() {
    $("#playBtn").onclick = toggle; $("#bigPlay").onclick = toggle;
    $("#reelCv").addEventListener("click", toggle);
    const seek = (e) => { const r = $("#tlIn").getBoundingClientRect(); S.t = clamp((e.clientX - r.left - 18) / S.pps, 0, S.T.total - 0.01); if (S.playing) { pause(); play(); } else { syncVideos(true); drawReel(); } };
    $("#ruler").addEventListener("pointerdown", seek);
    // scenes: select / resize / reorder
    let from = null, resize = null;
    $("#tlScenes").addEventListener("pointerdown", (e) => {
      const h = e.target.closest("[data-h]");
      if (h) { e.preventDefault(); e.stopPropagation(); const k = +h.dataset.h; resize = { k, x: e.clientX, d: S.T.scenes[k].dur }; h.setPointerCapture(e.pointerId); return; }
    });
    $("#tlScenes").addEventListener("pointermove", (e) => {
      if (!resize) return; const d = clamp(resize.d + (e.clientX - resize.x) / S.pps, 0.8, 12);
      S.doc.reel.scenes[resize.k].dur = Math.round(d * 10) / 10; renderTimeline();
    });
    $("#tlScenes").addEventListener("pointerup", () => { if (resize) { resize = null; save(); requestAudio(); inspect(); } });
    $("#tlScenes").addEventListener("click", (e) => {
      const el = e.target.closest(".scn"); if (!el || e.target.closest("[data-h]")) return;
      if (el.dataset.k === "end") { S.scene = -1; S.t = S.T.endStart + 1.5; } else { S.scene = +el.dataset.k; S.t = S.T.scenes[S.scene].start + Math.min(1.2, S.T.scenes[S.scene].dur * 0.6); }
      syncVideos(true); renderTimeline(); inspect();
    });
    $("#tlScenes").addEventListener("dragstart", (e) => { const el = e.target.closest(".scn"); if (!el || el.dataset.k === "end" || resize) { e.preventDefault(); return; } from = +el.dataset.k; el.classList.add("drag"); });
    $("#tlScenes").addEventListener("dragover", (e) => { e.preventDefault(); $$("#tlScenes .scn").forEach((x) => x.classList.remove("over")); const el = e.target.closest(".scn"); if (el && el.dataset.k !== "end") el.classList.add("over"); });
    $("#tlScenes").addEventListener("drop", (e) => { e.preventDefault(); const el = e.target.closest(".scn"); if (!el || el.dataset.k === "end" || from == null) return; const to = +el.dataset.k; const [m] = S.doc.reel.scenes.splice(from, 1); S.doc.reel.scenes.splice(to, 0, m); S.scene = to; from = null; save(); requestAudio(); renderTimeline(); inspect(); });
    $("#tlScenes").addEventListener("dragend", () => $$("#tlScenes .scn").forEach((x) => x.classList.remove("drag", "over")));
    window.addEventListener("resize", () => { if (S.tab === "reel") renderTimeline(); });
  }

  // ------------------------------------------------------------------ voice + music
  const audioKey = () => JSON.stringify([S.doc.reel.scenes.map((s) => s.vo || ""), S.doc.reel.voice]);
  let audioH = null, audioSeq = 0;
  function requestAudio(delay = 700) {
    clearTimeout(audioH);
    audioH = setTimeout(async () => {
      const seq = ++audioSeq;
      $("#audioState").textContent = S.doc.reel.voice === "none" ? "Updating music…" : "Recording voice…";
      try {
        const sc = S.doc.reel.scenes;
        const r = await post(`/api/runs/${RUN}/editor/audio`, { lines: sc.map((s) => s.vo || ""), voice: S.doc.reel.voice === "none" ? "auto" : S.doc.reel.voice,
          use_voice: S.doc.reel.voice !== "none", mood: S.doc.reel.mood || "upbeat", durs: sc.map((s) => s.dur || null), end_dur: END_DUR });
        if (seq !== audioSeq) return;
        r._key = audioKey(); S.audio = r;
        const AC = ac();
        const load = async (url) => { if (!url) return null; if (S.bufs[url]) return S.bufs[url]; const b = await (await fetch(url)).arrayBuffer(); S.bufs[url] = await AC.decodeAudioData(b); return S.bufs[url]; };
        [S.voiceBuf, S.musicBuf] = await Promise.all([r.voice ? load(r.voice.url) : null, load(r.music)]);
        $("#audioState").textContent = "";
        if (S.tab === "reel") renderTimeline();
        if (S.playing) { pause(); play(); }
      } catch (e) { $("#audioState").textContent = "Voice unavailable - preview is silent"; }
    }, delay);
  }
  let _ac = null;
  function ac() { if (!_ac) _ac = new (window.AudioContext || window.webkitAudioContext)(); return _ac; }

  function startAudio(from, dests) {
    stopAudio(); const AC = ac(); const now = AC.currentTime + 0.06; S.nodes = [];
    const master = AC.createGain(); master.gain.value = 1; dests.forEach((d) => master.connect(d));
    const mg = AC.createGain(); mg.gain.value = 0.55; mg.connect(master);
    if (S.musicBuf && S.doc.reel.mood !== "none" && from < S.musicBuf.duration) { const m = AC.createBufferSource(); m.buffer = S.musicBuf; m.connect(mg); m.start(now, from); S.nodes.push(m); }
    const A = S.audio;
    if (S.voiceBuf && A && A.voice && A._key === audioKey() && S.doc.reel.voice !== "none") {
      const vg = AC.createGain(); vg.gain.value = 1.15; vg.connect(master);
      S.T.scenes.forEach((x, i) => {
        const a = A.voice.starts[i], b = A.voice.starts[i + 1] ?? A.voice.duration;
        const len = Math.min(b - a, x.dur - LEAD + 0.05), s0 = x.start + LEAD, s1 = s0 + len;
        if (s1 <= from || len <= 0.05) return;
        const off = Math.max(0, from - s0);
        const src = AC.createBufferSource(); src.buffer = S.voiceBuf; src.connect(vg);
        src.start(now + Math.max(0, s0 - from), a + off, len - off); S.nodes.push(src);
        const t0 = now + Math.max(0, s0 - from);
        mg.gain.setTargetAtTime(0.18, Math.max(now, t0 - 0.06), 0.05); mg.gain.setTargetAtTime(0.55, now + (s1 - from), 0.2);
      });
    }
    S.master = master;
  }
  function stopAudio() { (S.nodes || []).forEach((n) => { try { n.stop(); } catch (e) {} }); S.nodes = []; if (S.master) { try { S.master.disconnect(); } catch (e) {} S.master = null; } }

  function syncVideos(seekOnly) {
    if (!S.T) S.T = timeline();
    S.T.scenes.forEach((x, i) => {
      const v = x.s.visual || {}, a = v.asset && asset(v.asset); if (!a || !a.video) return;
      const el = S.media.videos[a.id] || (S.media.videos[a.id] = Object.assign(document.createElement("video"), { src: a.url, muted: true, playsInline: true, preload: "auto", loop: true, crossOrigin: "anonymous" }));
      const inScene = S.t >= x.start && S.t < x.start + x.dur + 0.4;
      if (inScene) { const want = (S.t - x.start) % (el.duration || 999); if (seekOnly || Math.abs(el.currentTime - want) > 0.3) { el.currentTime = want; el.onseeked = () => { if (!S.playing) drawReel(); }; } if (!seekOnly && S.playing && el.paused) el.play().catch(() => {}); }
      else if (!el.paused) el.pause();
      if (seekOnly) el.pause();
    });
  }

  let raf = 0;
  function play(dests) {
    if (!S.T) S.T = timeline();
    if (S.t >= S.T.total - 0.05) S.t = 0;
    const AC = ac(); AC.resume();
    S.playing = true; $("#pframe").classList.add("playing"); $("#playBtn").textContent = "❚❚ Pause";
    startAudio(S.t, dests || [AC.destination]);
    const t0 = AC.currentTime + 0.06 - S.t;
    const loop = () => {
      S.t = Math.max(0, AC.currentTime - t0);
      if (S.t >= S.T.total) { S.t = S.T.total; drawReel(); pause(); if (S.onEnd) S.onEnd(); return; }
      syncVideos(false); drawReel();
      raf = requestAnimationFrame(loop);
    };
    syncVideos(false); loop();
  }
  function pause() { if (!S.playing) return; S.playing = false; cancelAnimationFrame(raf); stopAudio(); Object.values(S.media.videos).forEach((v) => v.pause()); $("#pframe").classList.remove("playing"); $("#playBtn").textContent = "▶ Play"; }
  function toggle() { S.playing ? pause() : play(); }

  // ------------------------------------------------------------------ reel inspector
  const ANIMS = [["pop", "Pop"], ["slide", "Slide up"], ["type", "Typewriter"], ["zoom", "Zoom"]];
  const TRANS = [["cut", "Cut"], ["fade", "Fade"], ["slide", "Push"], ["zoom", "Zoom"], ["wipe", "Wipe"]];
  const VIS = [["color", "Colour"], ["image", "Photo"], ["product", "Product"], ["video", "Video"]];
  const MOODS = [["upbeat", "Upbeat"], ["playful", "Playful"], ["warm", "Warm"], ["dramatic", "Dramatic"], ["none", "No music"]];
  function inspectScene() {
    const R = S.doc.reel, k = S.scene, x = R.scenes[k];
    const voiceOpts = `<option value="auto" ${R.voice === "auto" ? "selected" : ""}>Best for the language</option>` + Object.entries(S.voices).map(([id, n]) => `<option value="${id}" ${R.voice === id ? "selected" : ""}>${esc(n)}</option>`).join("") + `<option value="none" ${R.voice === "none" ? "selected" : ""}>No voice-over</option>`;
    const global = `
      <div class="sec">Whole reel</div>
      <label class="fld"><span>Voice</span><select id="rVoice">${voiceOpts}</select></label>
      <div class="fld"><span>Music</span></div><div class="chips in" id="rMood">${MOODS.map(([m, n]) => `<button data-m="${m}" class="${R.mood === m ? "on" : ""}">${n}</button>`).join("")}</div>
      <label class="tog">Highlight words as they're spoken <input type="checkbox" id="rCap" ${R.captions !== false ? "checked" : ""}></label>
      <label class="tog">Subtitles for the voice-over <input type="checkbox" id="rSubs" ${R.subs ? "checked" : ""}></label>
      <label class="tog">Story progress bars <input type="checkbox" id="rBars" ${R.bars !== false ? "checked" : ""}></label>
      <label class="fld"><span>End card line</span><input type="text" id="rEnd" value="${esc(R.end.line)}" maxlength="80"></label>
      <label class="fld"><span>Button on the end card</span><input type="text" id="rCta" value="${esc(R.end.cta)}" maxlength="30"></label>
      <div class="row-acts"><button class="b b-main b-sm" id="rExport">Render &amp; download MP4</button></div>`;
    if (!x) { $("#inspector").innerHTML = `<div class="ins-h"><h2>End card</h2></div><p class="hint">Your logo, the campaign line and a button. Edit the words below.</p>` + global; bindGlobal(); return; }
    const a = x.visual && x.visual.asset && asset(x.visual.asset);
    const same = (x.vo || "").trim() === (x.text || "").replace(/\*/g, "").trim();
    const natural = S.audio && S.audio.natural && S.audio.natural[k];
    $("#inspector").innerHTML = `
      <div class="ins-h"><h2>Scene ${k + 1}</h2><span class="mono">${(S.T && S.T.scenes[k] ? S.T.scenes[k].dur : 0).toFixed(1)}s</span></div>
      <label class="fld"><span>On screen <em class="dim">*word* = highlight</em></span><textarea id="sText" rows="2">${esc(x.text)}</textarea></label>
      <label class="tog">Voice says the same words <input type="checkbox" id="sSame" ${same ? "checked" : ""}></label>
      <label class="fld" id="sVoWrap" ${same ? "hidden" : ""}><span>Voice-over</span><textarea id="sVo" rows="2">${esc(x.vo)}</textarea></label>
      <div class="ai-row" id="sAi">${REWRITES.map(([n, i]) => `<button data-rw="${esc(i)}">${n}</button>`).join("")}</div>
      <div class="rng">Length <input type="range" id="sDur" min="0.8" max="8" step="0.1" value="${x.dur || natural || 2}"><span class="mono" id="sDurV">${x.dur ? x.dur.toFixed(1) + "s" : "auto"}</span></div>
      ${x.dur ? `<p class="hint"><a href="#" id="sAuto" style="text-decoration:underline">Back to auto</a> - follow the voice</p>` : `<p class="hint">Auto: the scene lasts as long as the voice. Drag the edge of a scene on the timeline too.</p>`}
      <div class="sec">Background</div>
      <div class="chips in" id="sVis">${VIS.map(([v, n]) => `<button data-v="${v}" class="${(x.visual || {}).type === v ? "on" : ""}">${n}</button>`).join("")}</div>
      ${(x.visual || {}).type !== "color" ? `<div class="pic"><div class="th-img ${a && a.kind === "cutout" ? "cut" : ""}" style="${a && !a.video ? `background-image:url('${a.url}')` : ""}">${a && a.video ? `<video src="${a.url}" muted style="width:100%;height:100%;object-fit:cover;border-radius:10px"></video>` : ""}</div><div class="acts"><button class="b b-sm" id="sPick">${a ? "Change" : "Choose"} ${(x.visual || {}).type === "video" ? "clip" : "picture"}</button></div></div>` : ""}
      <div class="sec">Text animation</div>
      <div class="chips in" id="sAnim">${ANIMS.map(([v, n]) => `<button data-v="${v}" class="${x.anim === v ? "on" : ""}">${n}</button>`).join("")}</div>
      <div class="sec">Transition in</div>
      <div class="chips in" id="sTr">${TRANS.map(([v, n]) => `<button data-v="${v}" class="${x.transition === v ? "on" : ""}">${n}</button>`).join("")}</div>
      <div class="row-acts">
        <button class="b b-sm" id="sAdd">Add scene after</button><button class="b b-sm" id="sDup">Duplicate</button>
        <button class="b b-sm" id="sDel" ${R.scenes.length < 2 ? "disabled" : ""}>Delete</button>
      </div>` + global;
    const redraw = (audio) => { save(); renderTimeline(); if (audio) requestAudio(); };
    $("#sText").oninput = (e) => { x.text = e.target.value; if ($("#sSame").checked) x.vo = x.text.replace(/\*/g, ""); redraw(true); };
    $("#sSame").onchange = (e) => { $("#sVoWrap").hidden = e.target.checked; if (e.target.checked) { x.vo = x.text.replace(/\*/g, ""); redraw(true); } };
    $("#sVo").oninput = (e) => { x.vo = e.target.value; redraw(true); };
    $("#sDur").oninput = (e) => { x.dur = +e.target.value; $("#sDurV").textContent = x.dur.toFixed(1) + "s"; renderTimeline(); };
    $("#sDur").onchange = () => { save(); requestAudio(); inspect(); };
    if ($("#sAuto")) $("#sAuto").onclick = (e) => { e.preventDefault(); x.dur = null; save(); requestAudio(); renderTimeline(); inspect(); };
    $("#sVis").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; const v = b.dataset.v;
      x.visual = { type: v, asset: v === "product" ? (S.doc.library.find((q) => q.kind === "cutout") || S.doc.library.find((q) => q.kind === "product") || {}).id : v === "image" ? (x.visual && x.visual.asset && !asset(x.visual.asset)?.video ? x.visual.asset : (S.doc.library.find((q) => !q.video && q.kind !== "logo") || {}).id) : v === "video" ? (S.doc.library.find((q) => q.video) || {}).id : null };
      if ((v === "video" || v === "product" || v === "image") && !x.visual.asset) openDrawer({ type: "scene", k }, v === "video" ? "video" : v === "product" ? "up" : "lib");
      redraw(); inspect(); };
    if ($("#sPick")) $("#sPick").onclick = () => openDrawer({ type: "scene", k }, (x.visual || {}).type === "video" ? "video" : "lib");
    $("#sAnim").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; x.anim = b.dataset.v; redraw(); inspect(); S.t = S.T.scenes[k].start + 0.01; play(); };
    $("#sTr").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; x.transition = b.dataset.v; redraw(); inspect(); S.t = Math.max(0, S.T.scenes[k].start - 0.6); play(); };
    $("#sAdd").onclick = () => { R.scenes.splice(k + 1, 0, { id: uid("sc"), text: "New *scene*", vo: "New scene", dur: null, visual: { type: "color" }, anim: "pop", transition: "slide" }); S.scene = k + 1; redraw(true); inspect(); };
    $("#sDup").onclick = () => { R.scenes.splice(k + 1, 0, JSON.parse(JSON.stringify(Object.assign({}, x, { id: uid("sc") })))); S.scene = k + 1; redraw(true); inspect(); };
    $("#sDel").onclick = () => { R.scenes.splice(k, 1); S.scene = Math.max(0, k - 1); redraw(true); inspect(); };
    $("#sAi").onclick = async (e) => {
      const b = e.target.closest("[data-rw]"); if (!b) return; b.classList.add("busy"); const old = b.textContent; b.textContent = "Writing…";
      try { const r = await post(`/api/runs/${RUN}/editor/rewrite`, { piece: { text: x.text, vo: x.vo }, instruction: b.dataset.rw + ". 'text' is shown on screen (max 8 words), 'vo' is spoken." }); x.text = r.text; x.vo = same ? r.text.replace(/\*/g, "") : r.vo; redraw(true); inspect(); }
      catch (err) { toast(err.message); b.classList.remove("busy"); b.textContent = old; }
    };
    bindGlobal();
  }
  function bindGlobal() {
    const R = S.doc.reel;
    $("#rVoice").onchange = (e) => { R.voice = e.target.value; save(); requestAudio(0); };
    $("#rMood").onclick = (e) => { const b = e.target.closest("[data-m]"); if (!b) return; R.mood = b.dataset.m; save(); requestAudio(0); inspect(); };
    $("#rCap").onchange = (e) => { R.captions = e.target.checked; save(); drawReel(); };
    $("#rSubs").onchange = (e) => { R.subs = e.target.checked; save(); drawReel(); };
    $("#rBars").onchange = (e) => { R.bars = e.target.checked; save(); drawReel(); };
    $("#rEnd").oninput = (e) => { R.end.line = e.target.value; save(); renderTimeline(); };
    $("#rCta").oninput = (e) => { R.end.cta = e.target.value; save(); drawReel(); };
    $("#rExport").onclick = exportReel;
  }

  // ------------------------------------------------------------------ export the reel (record the canvas + mixed audio)
  async function exportReel() {
    if (!window.MediaRecorder) { toast("This browser can't record video - try Chrome or Edge"); return; }
    pause(); S.T = timeline();
    const ov = $("#renderOv"); ov.hidden = false; $("#ovTitle").textContent = "Rendering your reel"; $("#ovBar").style.width = "0%";
    $("#ovNote").textContent = "Keep this tab open - we record the edit in real time.";
    const cv = reelCv(), mini = $("#ovCv"); mini.width = 180; mini.height = Math.round(180 * cv.height / cv.width);
    const AC = ac(); await AC.resume();
    const dest = AC.createMediaStreamDestination();
    const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const types = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) || "";
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000 });
    const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    const tick = setInterval(() => { $("#ovBar").style.width = `${(S.t / S.T.total) * 100}%`; mini.getContext("2d").drawImage(cv, 0, 0, mini.width, mini.height); }, 120);
    S.t = 0; drawReel();
    rec.start(250);
    await new Promise((r) => setTimeout(r, 150));
    S.onEnd = () => { S.onEnd = null; setTimeout(() => rec.stop(), 250); };
    play([AC.destination, dest]);
    await done; clearInterval(tick);
    $("#ovTitle").textContent = "Finishing the MP4…"; $("#ovBar").style.width = "100%";
    $("#ovNote").textContent = "Making it Instagram-ready (H.264, loudness-matched).";
    try {
      const fd = new FormData(); fd.append("file", new Blob(chunks, { type: mime || "video/webm" }), "take.webm");
      const r = await post(`/api/runs/${RUN}/editor/export`, fd);
      $("#ovTitle").textContent = "Your reel is ready";
      $("#ovNote").innerHTML = `<a class="b b-main" href="${r.url}" download="${esc(r.name)}">Download MP4</a> <button class="b" id="ovClose">Close</button>`;
      $("#ovClose").onclick = () => (ov.hidden = true);
      const a = document.createElement("a"); a.href = r.url; a.download = r.name; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) {
      $("#ovTitle").textContent = "Couldn't finish the MP4"; $("#ovNote").innerHTML = `${esc(e.message)} <button class="b" id="ovClose">Close</button>`; $("#ovClose").onclick = () => (ov.hidden = true);
    }
  }

  // ================================================================== media drawer
  function openDrawer(target, tab) {
    S.pick = target;
    $("#drTitle").textContent = target.type === "product" ? "Add your product photo" : target.type === "scene" && (S.doc.reel.scenes[target.k].visual || {}).type === "video" ? "Choose a video clip" : "Choose a picture";
    $("#drawer").hidden = false; $("#drScrim").hidden = false;
    drTab(tab || "lib");
  }
  function closeDrawer() { $("#drawer").hidden = true; $("#drScrim").hidden = true; S.pick = null; }
  function bindDrawer() {
    $("#drClose").onclick = closeDrawer; $("#drScrim").onclick = closeDrawer;
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#drawer").hidden) closeDrawer(); });
    $$(".dr-tabs button").forEach((b) => b.addEventListener("click", () => drTab(b.dataset.dt)));
    $("#fileIn").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) await uploadFile(f); };
  }
  function tile(a, extra = "") {
    return `<div class="gi ${a.kind === "cutout" || a.kind === "logo" ? "cut" : ""}" data-id="${a.id}" style="${a.video ? "" : `background-image:url('${a.url}')`}">${a.video ? `<video src="${a.url}" muted preload="metadata"></video>` : ""}<span class="tag">${{ cutout: "Your product · cut-out", product: "Your product", ai: "AI photo", stock: "Real photo", site: "Your website", photo: "Your upload", video: "Clip", logo: "Logo" }[a.kind] || a.kind}</span>${a.credit && a.kind === "stock" ? `<span class="cr">${esc(a.credit)}</span>` : ""}${!a.video && a.kind !== "cutout" && a.kind !== "logo" ? `<button class="mini" data-cut="${a.id}">Cut out</button>` : ""}${extra}</div>`;
  }
  function drTab(t) {
    $$(".dr-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.dt === t));
    const body = $("#drBody"), lib = (S.doc.library || []).filter((a) => a.kind !== "logo");
    const wantVideo = S.pick && S.pick.type === "scene" && (S.doc.reel.scenes[S.pick.k].visual || {}).type === "video";
    if (t === "lib") {
      const items = lib.filter((a) => (wantVideo ? a.video : !a.video));
      body.innerHTML = (items.length ? `<div class="grid">${items.map((a) => tile(a)).join("")}</div>` : `<p class="empty">Nothing here yet - search real photos, make an AI photo or upload your own.</p>`);
    }
    if (t === "stock") {
      const q = (S.doc.queries && S.doc.queries[0]) || S.doc.brand.name;
      body.innerHTML = `<form class="srch" id="sForm"><input id="sQ" value="${esc(q)}" placeholder="Search real photos"><button class="b b-sm">Search</button></form>
        <p class="note">${S.stockVideo ? "Professional photos from <b>Pexels</b> - free to use in ads." : "Free community photos (Openverse &amp; Wikimedia) - quality varies, pick carefully. For professional stock photos <b>and video footage</b>, add a free Pexels key: <b>PEXELS_API_KEY=</b> in <b>.env</b> (pexels.com/api)."}</p><div id="sRes"></div>`;
      $("#sForm").onsubmit = (e) => { e.preventDefault(); search($("#sQ").value, false); };
      search(q, false);
    }
    if (t === "video") {
      if (!S.stockVideo) { body.innerHTML = `<p class="note">Real video footage comes from <b>Pexels</b> (free). Get a key in one minute at <b>pexels.com/api</b>, add <b>PEXELS_API_KEY=your_key</b> to the <b>.env</b> file and restart. Until then, scenes can use your photos, product or colour.</p>${lib.filter((a) => a.video).length ? `<div class="grid">${lib.filter((a) => a.video).map((a) => tile(a)).join("")}</div>` : ""}`; return; }
      const q = (S.doc.queries && S.doc.queries[0]) || S.doc.brand.name;
      body.innerHTML = `<form class="srch" id="sForm"><input id="sQ" value="${esc(q)}" placeholder="Search video clips"><button class="b b-sm">Search</button></form><div id="sRes"></div>`;
      $("#sForm").onsubmit = (e) => { e.preventDefault(); search($("#sQ").value, true); };
      search(q, true);
    }
    if (t === "ai") {
      const s = S.tab === "carousel" ? items()[S.cur] : S.doc.reel.scenes[S.scene] || {};
      const idea = (S.doc.scene_prompts && S.doc.scene_prompts[0]) || `${S.doc.brand.name}: ${(s.title || s.text || "").replace(/\*/g, "")}`;
      body.innerHTML = `<p class="note">Describe the photo - a real moment, the place, the light. Your <b>actual product</b> is best added by upload; AI can't draw your exact product.</p>
        <textarea id="aiP">${esc(idea)}</textarea><button class="b b-sm" id="aiGo">Make the photo</button> <span class="dim" id="aiState" style="font-size:13px;margin-left:8px"></span>`;
      $("#aiGo").onclick = async () => {
        $("#aiGo").disabled = true; $("#aiState").textContent = "Shooting… (about 20-40 seconds)";
        try {
          let a = await post("/api/library/ai", { prompt: $("#aiP").value, aspect: S.tab === "reel" ? "9:16" : S.doc.look.aspect });
          if (a.error) { $("#aiState").textContent = `The free photo studio is busy - retrying in ${a.wait}s…`; await new Promise((r) => setTimeout(r, a.wait * 1000)); a = await post("/api/library/ai", { prompt: $("#aiP").value, aspect: "4:5" }); }
          if (a.error) throw new Error("Still busy - try again in a minute.");
          addAsset(a); use(a);
        } catch (e) { $("#aiState").textContent = e.message; }
        if ($("#aiGo")) $("#aiGo").disabled = false;
      };
    }
    if (t === "up") {
      body.innerHTML = `<div class="drop" id="drop"><b style="color:var(--bone)">Drop a photo here</b><br><span>or click to choose · product photos on a plain background get cut out automatically</span></div>`;
      const d = $("#drop");
      d.onclick = () => $("#fileIn").click();
      d.ondragover = (e) => { e.preventDefault(); d.classList.add("over"); }; d.ondragleave = () => d.classList.remove("over");
      d.ondrop = (e) => { e.preventDefault(); d.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) uploadFile(f); };
    }
    body.onclick = async (e) => {
      const cut = e.target.closest("[data-cut]");
      if (cut) { e.stopPropagation(); const a = asset(cut.dataset.cut); cut.textContent = "Cutting…"; try { const r = await post("/api/library/cutout", { url: a.url }); if (r.error) throw new Error(r.message); addAsset(r); toast("Background removed"); drTab("lib"); } catch (err) { toast(err.message, 4000); cut.textContent = "Cut out"; } return; }
      const g = e.target.closest(".gi[data-id]"); if (g) { const a = asset(g.dataset.id); if (a) use(a); return; }
      const r = e.target.closest(".gi[data-full]");
      if (r) { r.classList.add("loading"); try { const a = await post("/api/library/add", { url: r.dataset.full, credit: r.dataset.credit, video: r.dataset.video === "1" }); addAsset(a); use(a); } catch (err) { toast(err.message); r.classList.remove("loading"); } }
    };
  }
  async function search(q, video) {
    const box = $("#sRes"); if (!box) return; box.innerHTML = `<p class="empty">Searching…</p>`;
    try {
      const r = await api(`/api/library/search?q=${encodeURIComponent(q)}&video=${video}&orientation=${S.tab === "reel" ? "portrait" : "portrait"}`);
      if (!r.results.length) { box.innerHTML = `<p class="empty">No results - try simpler words (e.g. “runner”, “smartwatch”).</p>`; return; }
      box.innerHTML = `<div class="grid">${r.results.map((x) => `<div class="gi" data-full="${esc(x.full)}" data-credit="${esc(x.credit)}" data-video="${x.video ? 1 : 0}" style="background-image:url('${esc(x.thumb)}')">${x.video ? `<span class="tag">${Math.round(x.duration || 0)}s clip</span>` : ""}<span class="cr">${esc(x.credit)}</span></div>`).join("")}</div>`;
    } catch (e) { box.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  }
  async function uploadFile(f) {
    toast("Uploading…");
    try {
      const fd = new FormData(); fd.append("file", f);
      const a = await post("/api/library/upload", fd); addAsset(a);
      if (S.pick && S.pick.type === "product") {
        a.kind = "product"; S.doc.brand.product = a.url;
        const c = await post("/api/library/cutout", { url: a.url });
        if (!c.error) { addAsset(c); S.doc.brand.cutout = c.url; toast("Product cut out - it's now on your product slides"); placeProduct(c); }
        else { toast(c.message, 4500); placeProduct(a); }
        $("#realBar").hidden = true; closeDrawer(); return;
      }
      use(a);
    } catch (e) { toast(e.message); }
  }
  function placeProduct(a) { // the real product goes on every product slide and the first product/photo scene
    (S.doc.posts || []).forEach((s) => { if (s.type === "product" || s.kind === "product") s.img = a.id; });
    S.doc.carousel.forEach((s) => { if (s.kind === "product" || s.wants === "product" || (s.kind === "cover" && !s.img)) { s.img = a.id; delete s.wants; } });
    const sc = S.doc.reel.scenes.find((x) => (x.visual || {}).type === "product") || S.doc.reel.scenes.find((x) => (x.visual || {}).type === "image");
    if (sc) sc.visual = { type: "product", asset: a.id };
    changed(); inspect(); renderTimeline();
  }
  function addAsset(a) { if (!asset(a.id)) S.doc.library.push(a); if (!a.video) NKR.image(a.url).then(() => changed(null, true)); save(); }
  function use(a) {
    const p = S.pick; if (!p) return;
    if (p.type === "slide") { const s = items()[p.i]; s.img = a.id; s.focus = { x: 0.5, y: 0.45, zoom: 1 }; delete s.wants; NKR.image(a.url).then(() => { changed(); inspect(); }); }
    if (p.type === "scene") { const x = S.doc.reel.scenes[p.k]; const type = a.video ? "video" : (x.visual || {}).type === "product" || a.kind === "cutout" ? "product" : "image"; x.visual = { type, asset: a.id }; NKR.image(a.video ? null : a.url).then(() => { save(); renderTimeline(); inspect(); syncVideos(true); }); }
    if (p.type === "product") { placeProduct(a); }
    closeDrawer();
  }

  init();
})();
