/* BrandMythus Edit Room - the client edits the campaign like an agency would: choose the look, change any word or
   picture, cut the reel on a timeline, then download PNG / ZIP / MP4. Rendering lives in render.js (NKR). */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const RUN = new URLSearchParams(location.search).get("run");
  const LEAD = 0.12, END_DUR = 3.2;

  const S = { set: "carousel", doc: null, voices: {}, stockVideo: false, aiVideo: false, tab: "carousel", cur: 0, scene: 0, audio: null, T: null,
              t: 0, playing: false, media: { videos: {} }, bufs: {}, pick: null };

  // ------------------------------------------------------------------ api
  async function api(path, opts = {}) {
    const r = await fetch(path, Object.assign({ headers: opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {} }, opts));
    if (!r.ok) { let m = "Something went wrong"; try { m = (await r.json()).detail || m; } catch (e) {} throw new Error(m); }
    return r.json();
  }
  const post = (p, body) => api(p, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) });

  function toast(msg, ms = 2600) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), ms); }

  // undo / redo: snapshots of what the client edits (typing in one go is one step)
  const H = { past: [], next: [], last: null, t: 0, on: false };
  const snap = () => JSON.stringify({ carousel: S.doc.carousel, posts: S.doc.posts, caption: S.doc.caption, hashtags: S.doc.hashtags, reel: S.doc.reel, look: S.doc.look, worlds: S.doc.worlds });
  function note(force) {
    if (!H.on) return;
    const now = snap();
    if (now === H.last) return;
    if (force || Date.now() - H.t > 900 || !H.past.length) { H.past.push(H.last); if (H.past.length > 60) H.past.shift(); }
    H.t = Date.now(); H.last = now; H.next = []; undoState();
  }
  function undoState() { $("#undoBtn").disabled = !H.past.length; $("#redoBtn").disabled = !H.next.length; }
  function travel(from, to) {
    if (!from.length) return;
    to.push(H.last); H.last = from.pop(); H.t = 0;
    Object.assign(S.doc, JSON.parse(H.last));
    S.cur = clamp(S.cur, 0, items().length - 1); S.scene = clamp(S.scene, 0, Math.max(0, S.doc.reel.scenes.length - 1));
    H.on = false; NKR.loadWorld(S.doc); dirs(); renderAll(); if (S.tab === "reel") { drawReel(); renderTimeline(); requestAudio(0); } save(); H.on = true;
    undoState();
  }
  const undo = () => { if (H.on && snap() !== H.last) note(true); travel(H.past, H.next); };
  const redo = () => travel(H.next, H.past);
  function removed(what) { note(true); BM.toast(`${what} deleted`, 6000, { label: "Undo", run: undo }); }

  let saveH = null, saveWarned = false;
  function save() {
    note();
    $("#saveState").textContent = "Saving…";
    clearTimeout(saveH);
    saveH = setTimeout(async () => {
      try {
        await api(`/api/runs/${RUN}/editor`, { method: "PUT", body: JSON.stringify(S.doc), headers: { "Content-Type": "application/json" } });
        $("#saveState").textContent = "Saved";
        saveWarned = false;
      } catch (e) {
        $("#saveState").textContent = "Not saved";
        if (!saveWarned) { saveWarned = true; toast("Couldn't save changes — we'll retry on your next edit.", 4000); }
      }
    }, 900);
  }

  // the canvas edits one set at a time: the carousel, or the campaign's single posts (each with its own style)
  const items = () => S.doc[S.set] || S.doc.carousel;
  const draw = (...a) => (S.set === "carousel" && NKR.carousel ? NKR.carousel : NKR.slide)(...a);  // carousels have their own design system
  const asset = (id) => (S.doc.library || []).find((a) => a.id === id);
  const uid = (p) => p + Math.random().toString(36).slice(2, 8);
  async function preload() { await Promise.all((S.doc.library || []).filter((a) => !a.video).map((a) => NKR.image(a.url)).concat([NKR.image(S.doc.brand.logo)])); }

  // ================================================================== init
  async function init() {
    const lost = () => { $("#lost").hidden = false; $("#saveState").textContent = ""; $("#lostTry").onclick = () => location.reload(); $("#lost a").focus(); };
    if (!RUN) { lost(); return; }
    let data;
    try { data = await api(`/api/runs/${RUN}/editor`); } catch (e) { lost(); return; }
    S.doc = data.doc; S.voices = data.voices; S.stockVideo = data.stock_video; S.aiVideo = false; // Reel footage comes from the local library and free stock.
    $("#brandName").textContent = S.doc.brand.name;
    document.title = `${S.doc.brand.name} · BrandMythus Edit Room`;
    api(`/api/runs/${RUN}/audience`).then((r) => { S.crowd = r || {}; }).catch(() => {});  // earlier viral tests, to compare against
    try { S.run = await api(`/api/runs/${RUN}`); $("#ideaName").textContent = `${S.run.kit.idea.name} — “${S.run.kit.idea.line}”`; } catch (e) {}
    await Promise.all(Object.keys(NKR.FONTS).map(NKR.loadFonts).concat(NKR.loadWorld(S.doc)));
    await preload();
    buildLook(); bindTop(); bindCarousel(); bindReel(); bindDrawer();
    renderAll();
    $("#saveState").textContent = "Saved";
    H.last = snap(); H.on = true;
    $("#undoBtn").onclick = undo; $("#redoBtn").onclick = redo;
    document.addEventListener("keydown", (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !/^[zy]$/i.test(e.key) || e.target.closest("input, textarea, [contenteditable]")) return;
      e.preventDefault(); e.key.toLowerCase() === "y" || e.shiftKey ? redo() : undo();
    });
    $$(".pn.fold h3 button").forEach((b) => (b.onclick = () => { const p = b.closest(".pn"); p.classList.toggle("open"); b.setAttribute("aria-expanded", p.classList.contains("open")); }));
    const hqUrl = `hq.html?brand=${encodeURIComponent(S.doc.brand.name)}`; $("#brandBack").href = hqUrl; $("#etBack").href = hqUrl;
    try {
      if (!localStorage.getItem("bm_edit_guide")) {
        const g = $("#guide3"), closeGuide = () => { g.hidden = true; try { localStorage.setItem("bm_edit_guide", "1"); } catch (_) {} };
        g.hidden = false;
        $("#guideOk").onclick = closeGuide;
        $("#guideOk").focus();
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !g.hidden) closeGuide(); });
      }
    } catch (_) {}
    if (S.doc.needs_copy) writeCarousel("", 4, true);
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
  /* the art director's directions: picking one redraws every post, slide and the reel in that world */
  const world = () => (S.doc.worlds || [])[S.doc.look.world || 0];
  async function pickWorld(i) {
    S.doc.look.theme = "world"; S.doc.look.world = i; S.doc.look.fonts = "auto";
    S.doc.posts = (S.doc.posts || []).map((p) => ({ ...p, theme: "world", form: undefined }));
    S.doc.carousel.forEach((s) => { delete s.form; });
    const w = world(), tr = ["cut"].concat(w.motion || []);
    S.doc.reel.scenes.forEach((x, k) => { x.transition = k ? tr[k % tr.length] : "cut"; });
    S.doc.look.palette = [w.pal.main, w.pal.ink, w.pal.paper];
    await NKR.loadWorld(S.doc); dirs(); changed("look"); inspect(); if (S.tab === "reel") { drawReel(); renderTimeline(); }
  }
  function dirs() {
    const ws = S.doc.worlds || [], on = S.doc.look.theme === "world" ? S.doc.look.world || 0 : -1;
    $("#dirs").innerHTML = ws.map((w, i) => `<button type="button" class="dir ${i === on ? "on" : ""}" data-w="${i}" aria-pressed="${i === on}"><canvas width="216" height="270"></canvas><span>${esc(w.name)}</span></button>`).join("");
    $("#dirWhy").textContent = on >= 0 ? ws[on].why : ws.length ? "" : "This campaign was made before our art director. Ask for directions and it gets a world of its own.";
    $("#dirNew").textContent = ws.length ? "Three fresh directions" : "Design it properly";
    (async () => {
      const s = (S.doc.posts || [])[0] || items()[0];
      for (let i = 0; i < ws.length; i++) { const d = { ...S.doc, look: { ...S.doc.look, theme: "world", world: i, fonts: "auto" } }; await NKR.loadWorld(d); const cv = $$("#dirs canvas")[i]; if (cv) NKR.slide(cv.getContext("2d"), 216, 270, d, { ...s, theme: "world", form: undefined, single: true }, 0, 1); }
    })();
  }
  function addPieces() {  // a reel made before the art director: up to three plain scenes become the campaign's own things
    const sc = S.doc.reel.scenes, plain = sc.filter((x) => (x.visual || {}).type === "color"), n = (S.doc.posts || []).length;
    if (!n || plain.length < 3 || sc.some((x) => (x.visual || {}).type === "piece")) return;
    [plain[Math.min(1, plain.length - 3)], plain[Math.floor(plain.length * 0.6)], plain[plain.length - 1]].slice(0, n).forEach((x, j) => { x.visual = { type: "piece", post: j }; });
  }
  async function newWorlds() {
    const b = $("#dirNew"), was = b.textContent; b.disabled = true; b.textContent = "Our art director is thinking…";
    try {
      const r = await post(`/api/runs/${RUN}/editor/worlds`, {});
      note(true); S.doc.worlds = r.worlds; (S.doc.posts || []).forEach((p, i) => { p.props = r.props[i] || {}; }); addPieces(); try { NKR.tune(S.doc); } catch (_) {}
      await pickWorld(0); toast("Three new directions. Pick the one that feels like you.");
    } catch (e) { toast(e.message); b.textContent = was; }
    b.disabled = false;
  }
  function buildLook() {
    dirs();
    $("#dirs").onclick = (e) => { const b = e.target.closest("[data-w]"); if (b) pickWorld(+b.dataset.w); };
    $("#dirNew").onclick = newWorlds;
    if (!(S.doc.worlds || []).length) { $("#stylePn").classList.add("open"); $("#stylePn h3 button").setAttribute("aria-expanded", "true"); }
    $("#themes").innerHTML = Object.entries(NKR.THEMES).map(([k, t]) => `<button class="th" data-th="${k}" title="${esc(t.note)}"><canvas width="216" height="270"></canvas><span>${t.name}</span></button>`).join("");
    $("#themes").onclick = (e) => {
      const b = e.target.closest("[data-th]"); if (!b) return;
      if (S.set === "posts") items()[S.cur].theme = b.dataset.th; else S.doc.look.theme = b.dataset.th;
      dirs(); inspect();
      changed("look");
    };
    $("#fonts").innerHTML = `<button data-f="auto">Auto</button>` + Object.entries(NKR.FONTS).map(([k, f]) => `<button data-f="${k}" style="font-family:${f.head.replace(/"/g, "'")};font-weight:${f.hw}">${f.name}</button>`).join("");
    $("#fonts").onclick = (e) => { const b = e.target.closest("[data-f]"); if (!b) return; S.doc.look.fonts = b.dataset.f; changed("look"); };
    const pals = [["Brand", S.doc.brand.colors]];
    if ((S.doc.brand.logo_colors || []).length >= 2) { const lc = S.doc.brand.logo_colors; pals.push(["Logo", [lc[0], NKR.color.lum(lc[1]) < 0.3 ? lc[1] : "#121212", "#F6F3EE"]]); }
    S.pals = pals.concat(PRESETS);
    $("#pals").innerHTML = S.pals.map(([n, p], i) => `<button class="pal" data-p="${i}" title="${n}">${p.map((c) => `<i style="background:${c}"></i>`).join("")}<b>${n}</b></button>`).join("");
    $("#pals").onclick = (e) => { const b = e.target.closest("[data-p]"); if (!b) return; S.doc.look.palette = [...S.pals[+b.dataset.p][1]]; toWorld(); changed("look"); };
    $$("#swatches input").forEach((inp) => inp.addEventListener("input", () => { S.doc.look.palette[+inp.dataset.sw] = inp.value; toWorld(); changed("look", true); }));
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
        draw(cv.getContext("2d"), 216, cv.height, d, Object.assign({}, s, { theme: k }), S.cur, items().length);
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
    $("#crowdBtn").onclick = () => crowdTest();
    $("#crowdClose").onclick = $("#crowdScrim").onclick = () => { $("#crowd").hidden = $("#crowdScrim").hidden = true; };
    $("#dlBtn").onclick = (e) => { e.stopPropagation(); $("#shMenu").hidden = true; $("#dlMenu").hidden = !$("#dlMenu").hidden; };
    $("#shBtn").onclick = (e) => { e.stopPropagation(); $("#dlMenu").hidden = true; $("#shMenu").hidden = !$("#shMenu").hidden; };
    document.addEventListener("click", () => { $("#dlMenu").hidden = true; $("#shMenu").hidden = true; });
    $("#shMenu").onclick = (e) => {
      const b = e.target.closest("[data-sh]"); if (!b) return;
      ({ schedule: openSchedule, approve: openApproval, ads: adsPack })[b.dataset.sh]();
    };
    $("#md").addEventListener("click", (e) => { if (e.target.id === "md" || e.target.closest("[data-close]")) closeModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#md").hidden) closeModal(); });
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
    hit = draw(cv.getContext("2d"), W, H, S.doc, items()[S.cur], S.cur, items().length);
    cv.classList.toggle("grab", !!hit);
  }
  function renderStrip() {
    const [W, H] = size(), tw = 168, th = Math.round(tw * H / W);
    $("#strip").innerHTML = items().map((s, i) => `<div class="sl ${i === S.cur ? "on" : ""}" draggable="true" data-i="${i}"><canvas width="${tw}" height="${th}"></canvas><i>${i + 1}</i></div>`).join("");
    $$("#strip canvas").forEach((cv, i) => draw(cv.getContext("2d"), tw, th, S.doc, items()[i], i, items().length));
    if ($("#addSlide")) $("#addSlide").onclick = () => { const s = { id: uid("s"), kind: "point", kicker: "", title: "New *slide*", body: "", img: null, focus: { x: 0.5, y: 0.45, zoom: 1 }, logo: true };
      if (S.set === "posts") Object.assign(s, { single: true, theme: (items()[S.cur] || {}).theme, caption: "", title: "New *post*" }); items().splice(S.cur + 1, 0, s); S.cur++; changed(); inspect(); };
  }
  function renderStripOne(i) {
    const cv = $$("#strip canvas")[i]; if (!cv) return;
    draw(cv.getContext("2d"), cv.width, cv.height, S.doc, items()[i], i, items().length);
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
    $("#askForm").onsubmit = (e) => { e.preventDefault(); writeCarousel($("#askInput").value.trim(), 4); };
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

  /* the colour controls: main, dark and light go into the campaign's own design, so every post, slide and reel scene follows */
  function toWorld() {
    const w = (S.doc.worlds || [])[S.doc.look.world || 0], [main, dark, light] = S.doc.look.palette || [];
    if (!w || !w.pal || !main) return;
    w.pal = { ...w.pal, main, ink: dark || w.pal.ink, paper: light || w.pal.paper };
  }

  /* the viral test: the piece on screen is shown to 100 simulated viewers; they say what they would do, and why */
  const PIECE_NAME = { post: "your post", carousel: "your carousel", reel: "your reel" };
  let crowdBusy = false;
  async function crowdTest() {
    const piece = S.tab === "reel" ? "reel" : S.set === "posts" ? "post" : "carousel";
    $("#crowdWhat").textContent = `100 simulated viewers see ${PIECE_NAME[piece]}`;
    $("#crowd").hidden = $("#crowdScrim").hidden = false;
    const old = (S.crowd || {})[piece];
    if (crowdBusy) return;
    crowdBusy = true; $("#crowdBtn").disabled = true;
    $("#crowdBody").innerHTML = `<div class="crowd-wait"><div class="dots">${Array.from({ length: 100 }, (_, i) => `<i style="animation-delay:${(i % 20) * 60}ms"></i>`).join("")}</div>
      <p><b>Showing ${PIECE_NAME[piece]} to 100 people…</b></p><p class="dim">They scroll past, stop, like, share or comment, just as in a real feed. This takes about a minute.</p></div>`;
    try {
      await flush();  // they see the words as they are now
      const r = await post(`/api/runs/${RUN}/audience`, { piece });
      S.crowd = { ...(S.crowd || {}), [piece]: r }; crowdShow(r, old);
    } catch (e) { $("#crowdBody").innerHTML = `<p class="crowd-err">${esc(e.message)}</p>${old ? "" : ""}`; if (old) crowdShow(old); }
    crowdBusy = false; $("#crowdBtn").disabled = false;
  }
  function crowdShow(r, before) {
    const tone = r.score >= 70 ? "strong" : r.score >= 45 ? "good" : "weak", word = { strong: "Likely to do well", good: "Could do well", weak: "Needs work" }[tone];
    const bar = (label, v, hi) => `<div class="cb"><span>${label}</span><i><em class="${hi ? "hi" : ""}" style="width:${Math.max(2, v)}%"></em></i><b>${v}%</b></div>`;
    const diff = before && before.score !== r.score ? `<span class="cdiff ${r.score > before.score ? "up" : "down"}">${r.score > before.score ? "+" : ""}${r.score - before.score} since last test</span>` : "";
    const list = (t, xs) => xs && xs.length ? `<div class="csec"><h4>${t}</h4><ul>${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";
    $("#crowdBody").innerHTML = `
      <div class="cscore ${tone}"><b>${r.score}</b><div><strong>${word}</strong><span>${r.stopped}% stopped scrolling · ${r.target_stopped}% of your audience</span>${diff}</div></div>
      ${r.verdict ? `<p class="cverdict">${esc(r.verdict)}</p>` : ""}
      <div class="cbars">${bar("Stopped", r.stopped, true)}${bar("Liked", r.actions.like)}${bar("Shared", r.actions.share)}${bar("Saved", r.actions.save)}${bar("Commented", r.actions.comment)}${bar("Scrolled past", r.actions.skip)}</div>
      ${list("What landed", r.landed)}${list("What missed", r.missed)}${list("How to improve the words", r.fixes)}
      <div class="csec"><h4>What people said</h4>${(r.voices || []).map((v) => `<div class="cvoice"><span class="ca ${v.action}">${esc(v.action === "skip" ? "scrolled past" : v.action)}</span><p>${esc(v.comment ? `“${v.comment}”` : v.why)}</p><small>${esc(v.who)}${v.comment && v.why ? ` · ${esc(v.why)}` : ""}</small></div>`).join("")}</div>
      <p class="hint">A rehearsal, not a promise: simulated viewers catch weak or confusing content early. Edit the words, then test again.</p>`;
  }

  /* slides and scenes that want a picture get one the campaign already has (its hero object or photo): nothing new is made */
  function fillWanted() {
    const pics = (S.doc.library || []).filter((a) => !a.video && ["concept", "ai", "cutout", "product", "stock", "photo"].includes(a.kind));
    if (!pics.length) return;
    let k = 0, any = false;
    S.doc.carousel.filter((s) => s.wants && !s.img).forEach((s) => { s.img = pics[k++ % pics.length].id; delete s.wants; any = true; });
    S.doc.reel.scenes.filter((x) => x.wants === "photo").forEach((x) => { x.visual = { type: "image", asset: pics[k++ % pics.length].id }; delete x.wants; any = true; });
    S.doc.scene_prompts = [];
    if (any) changed();
  }

  // ------------------------------------------------------------------ downloads
  function fileBase() { return (S.doc.brand.name || "brandmythus").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "brandmythus"; }
  function slideBlob(i, aspect) {
    return new Promise((res) => { const [W, H] = aspect ? NKR.ASPECTS[aspect] : size(); const cv = document.createElement("canvas"); cv.width = W; cv.height = H; draw(cv.getContext("2d"), W, H, S.doc, items()[i], i, items().length); cv.toBlob(res, "image/png"); });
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
    ["Plain English", "Rewrite in plain, natural English - no ad-speak"], ["Hindi", "Rewrite in simple Hindi (Devanagari)"], ["New angle", "Try a completely different angle on the same idea"]];

  /* a post that moves: played here, saved by the server */
  let playing = 0;
  function playPost(s) {
    const cv = $("#slideCv"); const me = ++playing, t0 = performance.now(), g = cv.getContext("2d");
    const step = () => { const t = (performance.now() - t0) / 1000; if (me !== playing || items()[S.cur] !== s) return; if (t > 5.5) { renderSlide(); return; } NKR.motion(g, cv.width, cv.height, S.doc, s, t, 6); requestAnimationFrame(step); };
    step();
  }
  async function movePost(b) {
    const was = b.textContent; b.disabled = true; b.textContent = "Making the video…";
    try { await api(`/api/runs/${RUN}/editor`, { method: "PUT", body: JSON.stringify(S.doc), headers: { "Content-Type": "application/json" } }); const r = await post(`/api/runs/${RUN}/editor/motion/${S.cur}`, {}); const a = document.createElement("a"); a.href = r.url; a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); toast("Saved. It's ready to post."); } catch (e) { toast(e.message); }
    b.disabled = false; b.textContent = was;
  }
  // what this piece is, in a world: choose another object, or the same one composed differently
  function formPicker(s) {
    if (!NKR.isWorld(S.doc, S.set === "posts" ? s : null)) return "";
    const cur = NKR.formOf(S.doc, s, S.cur), has = !!s.img;
    return `<label class="fld"><span>Made as</span><select id="iForm">${Object.entries(NKR.FORMS).filter(([k, f]) => k === cur || !(f.needs === "photo" && !has)).map(([k, f]) => `<option value="${k}" ${k === cur ? "selected" : ""}>${f.name}</option>`).join("")}</select></label>
      <div class="row-acts"><button class="b b-sm" id="iShuffle">Compose it differently</button>${S.set === "posts" ? '<button class="b b-sm" id="iPlay">Play it</button><button class="b b-sm" id="iMove">Save as video</button>' : ""}</div>`;
  }
  function inspectSlide() {
    const s = items()[S.cur]; if (!s) return;
    const a = asset(s.img);
    $("#inspector").innerHTML = `
      <div class="ins-h"><h2>Slide ${S.cur + 1}</h2><span class="mono">${items().length} slides</span></div>
      <label class="fld"><span>What this slide does</span><select id="iKind">${KINDS.map(([k, n]) => `<option value="${k}" ${k === s.kind ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label class="fld"><span>Small line on top</span><input type="text" id="iKicker" value="${esc(s.kicker)}" maxlength="40"></label>
      <label class="fld"><span>Big text <em class="dim">*word* = highlight</em></span><textarea id="iTitle" rows="2">${esc(s.title)}</textarea></label>
      ${s.options && s.options.length ? `<div class="alts"><span>Other headlines we liked</span>${s.options.map((o, i) => `<button data-alt="${i}">${esc(o)}</button>`).join("")}</div>` : ""}
      <label class="fld"><span>${s.kind === "chat" ? "More chat lines (Name: text)" : "Supporting line"}</span><textarea id="iBody" rows="2">${esc(s.body)}</textarea></label>
      ${formPicker(s)}
      <div class="ai-row" id="aiRow">${REWRITES.map(([n, i]) => `<button data-rw="${esc(i)}">${n}</button>`).join("")}</div>
      <div class="sec">Picture</div>
      <div class="pic"><div class="th-img ${a && a.kind === "cutout" ? "cut" : ""}" style="${a ? `background-image:url('${a.url}')` : ""}"></div>
        <div class="acts"><button class="b b-sm" id="iPick">${a ? "Change picture" : "Add a picture"}</button>${a ? `<button class="b b-sm b-ghost" id="iNoPic">No picture</button>` : ""}</div></div>
      ${a ? `<div class="rng">Zoom <input type="range" id="zoomR" aria-label="Zoom" min="0.5" max="3" step="0.01" value="${(s.focus && s.focus.zoom) || 1}"></div><p class="hint">Drag the picture on the slide to move it · scroll to zoom</p>` : ""}
      <label class="tog">Show logo / brand name <input type="checkbox" id="iLogo" ${s.logo !== false ? "checked" : ""}></label>
      <div class="row-acts">

        <button class="b b-sm" id="iPng">Download PNG</button>
      </div>
      <div class="sec">${S.set === "posts" ? "Caption for this post" : "Caption"}</div>
      <label class="fld"><textarea id="iCap" rows="4">${esc(S.set === "posts" ? (s.caption || "") : S.doc.caption)}</textarea></label>
      ${S.set === "posts" ? `<label class="fld"><span>Button text</span><input type="text" id="iCta" value="${esc(s.cta || "")}" maxlength="24"></label>` : ""}
      <label class="fld"><span>Hashtags</span><input type="text" id="iTags" value="${esc((S.doc.hashtags || []).join(" "))}"></label>
      <div class="row-acts"><button class="b b-sm" id="iCopy">Copy caption</button></div>
      <div class="sec">Predicted strength</div>
      <div class="strength" id="iStrength">${strengthHtml(s)}</div>`;
    const up = (k, v) => { s[k] = v; changed(null, true); };
    if ($("#iForm")) { $("#iForm").onchange = (e) => { s.form = e.target.value; changed(); inspect(); }; $("#iShuffle").onclick = () => { s.v = (s.v || 0) + 1; changed(); };
      if ($("#iPlay")) { $("#iPlay").onclick = () => playPost(s); $("#iMove").onclick = () => movePost($("#iMove")); } }
    $("#iKind").onchange = (e) => { s.kind = e.target.value; changed(); };
    $("#iKicker").oninput = (e) => up("kicker", e.target.value);
    $("#iTitle").oninput = (e) => up("title", e.target.value);
    const bare = (t) => String(t || "").replace(/^Friend:\s*/, "").replace(/\*/g, "").trim();
    const learn = (chosen, passed) => { if (chosen && passed && chosen !== passed) post(`/api/runs/${RUN}/editor/pick`, { slot: s.type || s.kind || "", chosen, passed }).catch(() => {}); };
    const before = bare(s.title);
    if (S.set === "posts") $("#iTitle").onchange = (e) => learn(bare(e.target.value), before);  // their own words teach the writers too
    document.querySelectorAll("#inspector [data-alt]").forEach((b) => b.onclick = () => {
      const i = +b.dataset.alt, was = bare(s.title), next = s.options[i];
      s.title = (/^Friend:/.test(s.title) ? "Friend: " : "") + next; s.options[i] = was;
      learn(next, was); changed(); inspect();
    });
    $("#iBody").oninput = (e) => up("body", e.target.value);
    $("#iLogo").onchange = (e) => up("logo", e.target.checked);
    $("#iPick").onclick = () => openDrawer({ type: "slide", i: S.cur });
    if ($("#iNoPic")) $("#iNoPic").onclick = () => { s.img = null; changed(); inspect(); };
    if ($("#zoomR")) $("#zoomR").oninput = (e) => { s.focus = s.focus || { x: 0.5, y: 0.45 }; s.focus.zoom = +e.target.value; changed(null, true); };
    if ($("#iDup")) $("#iDup").onclick = () => { items().splice(S.cur + 1, 0, JSON.parse(JSON.stringify(Object.assign({}, s, { id: uid("s") })))); S.cur++; changed(); inspect(); };
    if ($("#iDel")) $("#iDel").onclick = () => { note(true); H.t = 0; items().splice(S.cur, 1); S.cur = Math.max(0, S.cur - 1); changed(); inspect(); removed(S.set === "posts" ? "Post" : "Slide"); };
    $("#iPng").onclick = () => downloadSlide(S.cur);
    $("#iCap").oninput = (e) => { if (S.set === "posts") s.caption = e.target.value; else S.doc.caption = e.target.value; save(); };
    if ($("#iCta")) $("#iCta").oninput = (e) => up("cta", e.target.value);
    $("#iTags").oninput = (e) => { S.doc.hashtags = e.target.value.split(/\s+/).filter(Boolean); save(); };
    $("#iCopy").onclick = copyCaption;
    $("#iStrength").onclick = (e) => { if (e.target.closest("[data-score]")) checkStrength(s); };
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

  // ------------------------------------------------------------------ predicted strength (scored on the words as they are now)
  const scoreKey = (s) => JSON.stringify([s.kicker, s.title, s.body, S.set === "posts" ? s.caption : S.doc.caption]);
  function strengthHtml(s) {
    const r = (S.scores || {})[s.id];
    if (!r || r.key !== scoreKey(s)) return `<p class="hint">How likely is this slide to stop a scroll? A strict creative director scores the hook, clarity, brand, call to action and cultural fit${r ? " - the words changed since the last check" : ""}.</p><div class="row-acts"><button class="b b-sm" data-score>${r ? "Check again" : "Check strength"}</button></div>`;
    const v = r.score >= 80 ? "strong" : r.score >= 65 ? "good" : "weak";
    const NAMES = { hook: ["Hook", 25], clarity: ["Clarity", 20], brand: ["Brand", 20], action: ["Call to action", 15], culture: ["Cultural fit", 20] };
    return `<div class="st-top"><b class="st-n ${v}">${r.score}</b><span>/100 · ${{ strong: "Strong", good: "Good", weak: "Needs work" }[v]}${r.learned ? " · uses this brand's real results" : ""}</span></div>
      <p class="st-v">${esc(r.verdict)}</p>
      <div class="st-parts">${Object.entries(NAMES).map(([k, [n, cap]]) => `<div><span>${n}</span><i><em style="width:${Math.round(((r.parts || {})[k] || 0) / cap * 100)}%"></em></i><b>${(r.parts || {})[k] || 0}/${cap}</b></div>`).join("")}</div>
      ${(r.fixes || []).length ? `<ul class="st-fix">${r.fixes.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
      <div class="row-acts"><button class="b b-sm" data-score>Check again</button></div>`;
  }
  async function checkStrength(s) {
    const b = $("#iStrength [data-score]");
    if (b) { b.disabled = true; b.textContent = "Scoring…"; }
    const a = asset(s.img), i = items().indexOf(s), plain = (x) => (x || "").replace(/\*/g, "");
    const item = { kind: S.set === "posts" ? "single post" : `carousel slide ${i + 1} of ${items().length}`, type: s.type || s.kind,
      kicker: plain(s.kicker), title: plain(s.title), body: plain(s.body), caption: S.set === "posts" ? s.caption || "" : S.doc.caption || "",
      picture: a ? ({ cutout: "the real product, cut out", product: "the real product", ai: "an AI photo", stock: "a stock photo", shoot: "the real product in an AI scene" }[a.kind] || a.kind) : "none" };
    try {
      const r = await post("/api/score", { run_id: RUN, item });
      S.scores = S.scores || {}; S.scores[s.id] = { ...r, key: scoreKey(s) };
    } catch (err) { toast(err.message, 3600); }
    if (items()[S.cur] === s && $("#iStrength")) $("#iStrength").innerHTML = strengthHtml(s);
  }

  // ================================================================== post & share
  function modal(html) { $("#mdCard").innerHTML = html; $("#md").hidden = false; }
  function closeModal() { $("#md").hidden = true; $("#mdCard").innerHTML = ""; }
  const pad = (n) => String(n).padStart(2, "0");
  const localInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  async function flush() { clearTimeout(saveH); await api(`/api/runs/${RUN}/editor`, { method: "PUT", body: JSON.stringify(S.doc) }); $("#saveState").textContent = "Saved"; }

  function openSchedule() {
    const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(19, 0, 0, 0);  // 7 pm tomorrow: a good default slot for Indian feeds
    const reel = S.run && S.run.production && S.run.production.reel;
    const one = S.set === "posts";
    modal(`<h4>Schedule or post</h4><p class="dim">We post it for you at the time you pick. Posting needs your Instagram / Facebook connected once.</p>
      <label class="fld"><span>What to post</span><select id="mWhat">
        <option value="set">${one ? `This single post (post ${S.cur + 1})` : `This carousel (${items().length} slides)`}</option>
        ${reel ? `<option value="reel">The campaign reel</option>` : ""}</select></label>
      <label class="fld"><span>When</span><input type="datetime-local" id="mWhen" value="${localInput(t)}"></label>
      <div class="fld"><span>Where</span><div class="chans" id="mCh"><label><input type="checkbox" value="instagram" checked> Instagram <em id="cIg">checking…</em></label><label><input type="checkbox" value="facebook"> Facebook <em id="cFb"></em></label></div></div>
      <label class="fld"><span>Caption</span><textarea id="mCap" rows="5">${esc(one ? `${items()[S.cur].caption || ""}\n\n${(S.doc.hashtags || []).join(" ")}`.trim() : captionText())}</textarea></label>
      <p class="hint" id="mNote"></p>
      <div class="md-acts"><button class="b b-ghost" data-close>Cancel</button><button class="b" id="mNow">Post now</button><button class="b b-main" id="mGo">Schedule</button></div>`);
    api("/api/connections").then((c) => {
      const lab = (x) => (x.ready ? "connected" : "not connected yet");
      $("#cIg").textContent = lab(c.instagram); $("#cFb").textContent = lab(c.facebook);
      $("#cIg").className = c.instagram.ready ? "ok" : ""; $("#cFb").className = c.facebook.ready ? "ok" : "";
      if (!c.instagram.ready && !c.facebook.ready) $("#mNote").innerHTML = `Not connected yet - you can still schedule; it posts once Instagram is connected. The <a href="calendar.html">calendar</a> shows the one-time steps.`;
    }).catch(() => {});
    const send = async (now) => {
      const btn = now ? $("#mNow") : $("#mGo"), old = btn.textContent;
      const platforms = $$("#mCh input:checked").map((x) => x.value);
      if (!platforms.length) { toast("Pick Instagram or Facebook"); return; }
      const when = now ? Date.now() / 1000 : new Date($("#mWhen").value).getTime() / 1000;
      if (!now && !(when > Date.now() / 1000)) { toast("Pick a time in the future"); return; }
      btn.disabled = true; btn.textContent = "Preparing…";
      try {
        const reelPick = $("#mWhat").value === "reel";
        const fd = new FormData();
        const idx = reelPick ? [] : one ? [S.cur] : items().map((_, i) => i);
        for (const i of idx) fd.append("files", await slideBlob(i), `${pad(i + 1)}.png`);
        fd.append("meta", JSON.stringify({ when, kind: reelPick ? "reel" : idx.length > 1 ? "carousel" : "image", platforms, caption: $("#mCap").value,
          run_id: RUN, brand: S.doc.brand.name, title: `${S.doc.brand.name} · ${reelPick ? "reel" : one ? `post ${S.cur + 1}` : "carousel"}`,
          media_urls: reelPick ? [reel] : [], score: ((S.scores || {})[(items()[S.cur] || {}).id] || {}).score }));
        let item = await post("/api/schedule", fd);
        if (now) { btn.textContent = "Posting…"; item = await post(`/api/schedule/${item.id}/publish`, {}); }
        const at = new Date(item.when * 1000).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        $("#mdCard").innerHTML = `<h4>${item.status === "posted" ? "Posted" : now ? "Saved - not posted yet" : "Scheduled"}</h4>
          <p class="dim">${item.status === "posted" ? (item.results || []).map((r) => r.permalink ? `<a href="${esc(r.permalink)}" target="_blank" rel="noopener">See it on ${esc(r.platform)}</a>` : esc(r.platform)).join(" · ")
            : item.note ? esc(item.note) : `It goes out on ${at}.`}</p>
          <div class="md-acts"><button class="b b-ghost" data-close>Close</button><a class="b b-main" href="calendar.html">Open calendar</a></div>`;
      } catch (err) { toast(err.message, 4200); btn.disabled = false; btn.textContent = old; }
    };
    $("#mGo").onclick = () => send(false);
    $("#mNow").onclick = () => send(true);
  }

  async function openApproval() {
    modal(`<h4>Send to your client</h4><p class="dim">Making a private review link…</p>`);
    try {
      await flush();
      const a = await post("/api/approvals", { run_id: RUN, set: S.set === "posts" ? "posts" : "carousel" });
      const link = location.origin + a.link;
      $("#mdCard").innerHTML = `<h4>Send to your client</h4>
        <p class="dim">They open this link - no account needed - see the ${S.set === "posts" ? "posts" : "carousel"} and the reel, and tap <b>Approve</b> or <b>Ask for changes</b>. Their answer shows up on your <a href="team.html">Team page</a>.</p>
        <div class="linkbox"><input readonly value="${esc(link)}" id="mLink"><button class="b b-sm b-main" id="mCopy">Copy</button></div>
        <p class="hint">Anyone with this link can see and comment on this campaign, so share it only with your client. It always shows your latest saved edits.</p>
        <div class="md-acts"><button class="b b-ghost" data-close>Done</button><a class="b" href="${esc(a.link)}" target="_blank" rel="noopener">Preview</a></div>`;
      $("#mCopy").onclick = () => navigator.clipboard.writeText(link).then(() => toast("Link copied"));
    } catch (err) { $("#mdCard").innerHTML = `<h4>Couldn't make the link</h4><p class="dim">${esc(err.message)}</p><div class="md-acts"><button class="b" data-close>Close</button></div>`; }
  }

  async function adsPack() {
    modal(`<h4>Google Ads pack</h4><p class="dim">Writing headlines and descriptions to Google's limits and making the images in all three shapes Google asks for. About 20 seconds…</p><div class="bar"><i class="run"></i></div>`);
    try {
      const fd = new FormData(), n = Math.min(3, items().length);
      for (let i = 0; i < n; i++) { fd.append("files", await slideBlob(i, "1:1"), `square-${pad(i + 1)}.png`); fd.append("files", await slideBlob(i, "4:5"), `portrait-${pad(i + 1)}.png`); }
      if (S.doc.brand.website) fd.append("url", S.doc.brand.website);
      const r = await fetch(`/api/runs/${RUN}/adpack`, { method: "POST", body: fd });
      if (!r.ok) { let m = "Couldn't make the pack"; try { m = (await r.json()).detail || m; } catch (e) {} throw new Error(m); }
      saveBlob(await r.blob(), `${fileBase()}-google-ads-pack.zip`);
      $("#mdCard").innerHTML = `<h4>Downloaded</h4><p class="dim">Inside: headlines, long headlines and descriptions (already within Google's character limits), square, portrait and landscape images, and a CSV. In Google Ads, start a Performance Max campaign and upload these into the asset group - the README in the ZIP walks you through it.</p><div class="md-acts"><button class="b b-main" data-close>Done</button></div>`;
    } catch (err) { $("#mdCard").innerHTML = `<h4>Couldn't make the pack</h4><p class="dim">${esc(err.message)}</p><div class="md-acts"><button class="b" data-close>Close</button></div>`; }
  }

  // ================================================================== reel
  const reelCv = () => $("#reelCv");
  function reelSize() { const a = S.doc.reel.aspect || "9:16"; return { "9:16": [1080, 1920], "4:5": [1080, 1350], "1:1": [1080, 1080] }[a]; }
  function sizeReel() { const cv = reelCv(), [W, H] = reelSize(); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } }

  function timeline() {
    return NKR.timeline(S.doc, S.audio?._key === audioKey() ? S.audio : null, LEAD, END_DUR);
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
  const audioKey = () => JSON.stringify([S.doc.reel.target,S.doc.reel.pace,S.doc.reel.style,S.doc.reel.scenes.map((s) => [s.dur,s.vo || "", s.role || "", s.emotion || ""]), S.doc.reel.voice, S.doc.reel.mood]);
  let audioH = null, audioSeq = 0, audioPromise = null;
  /* editorial sound design for every reel: transition whooshes, beat hits & world accents */
  const sfxEvents = () => (NKR.sfx ? NKR.sfx(S.doc, timeline()) : []);
  const sfxKey = () => JSON.stringify([S.audio?.durs, S.doc.reel.style, S.doc.look.world, S.doc.reel.pace, S.doc.reel.grade, S.doc.reel.scenes.map((s) => [s.text, s.role, s.transition, s.dur, (s.visual || {}).type, (s.visual || {}).post])]);
  async function loadSfx() {
    const ev = sfxEvents(), key = sfxKey(); if (!ev.length || S.sfxKey === key) return;
    try { const r = await post(`/api/runs/${RUN}/editor/sfx`, { events: ev, total: timeline().total }); S.sfxBuf = await ac().decodeAudioData(await (await fetch(r.url)).arrayBuffer()); S.sfxKey = key; } catch (_) {}
  }
  async function fetchAudioNow() {
    const seq = ++audioSeq;
    $("#audioState").textContent = S.doc.reel.voice === "none" ? "Updating music…" : "Recording voice…";
    try {
      const sc = S.doc.reel.scenes;
      const r = await post(`/api/runs/${RUN}/editor/audio`, {
        lines: sc.map((s) => s.vo || ""), voice: S.doc.reel.voice === "none" ? "auto" : S.doc.reel.voice,
        use_voice: S.doc.reel.voice !== "none", mood: S.doc.reel.mood || "upbeat",
        target: S.doc.reel.target || 0, pace: S.doc.reel.style ? S.doc.reel.pace : "",
        durs: sc.map((s) => s.dur || null), end_dur: END_DUR,
        roles: sc.map((s) => s.role || ""), emotions: sc.map((s) => s.emotion || ""),
      });
      if (seq !== audioSeq) return;
      r._key = audioKey(); S.audio = r;
      if ($("#reelReview") && S.review) $("#reelReview").textContent = S.review();
      const AC = ac();
      const load = async (url) => { if (!url) return null; if (S.bufs[url]) return S.bufs[url]; const b = await (await fetch(url)).arrayBuffer(); S.bufs[url] = await AC.decodeAudioData(b); return S.bufs[url]; };
      [S.voiceBuf, S.musicBuf] = await Promise.all([r.voice ? load(r.voice.url) : null, load(r.music)]);
      $("#audioState").textContent = ""; await loadSfx();
      if (S.tab === "reel") renderTimeline();
      if (S.playing) { pause(); play(); }
    } catch (e) { $("#audioState").textContent = "Voice unavailable - preview is silent"; }
  }
  function requestAudio(delay = 700) {
    clearTimeout(audioH);
    audioH = setTimeout(() => { audioPromise = fetchAudioNow(); }, delay);
  }
  async function ensureAudio() {
    clearTimeout(audioH);
    if (S.audio && S.audio._key === audioKey()) {
      if (audioPromise) await audioPromise;
      return;
    }
    audioPromise = fetchAudioNow();
    await audioPromise;
  }
  let _ac = null;
  function ac() { if (!_ac) _ac = new (window.AudioContext || window.webkitAudioContext)(); return _ac; }

  function startAudio(from, dests) {
    stopAudio(); const AC = ac(); const now = AC.currentTime + 0.06; S.nodes = [];
    const master = AC.createGain(); master.gain.value = 1; dests.forEach((d) => master.connect(d));
    const mg = AC.createGain(); mg.gain.value = 0.55; mg.connect(master);
    if (S.sfxBuf && S.sfxKey === sfxKey() && from < S.sfxBuf.duration) { const x = AC.createBufferSource(), xg = AC.createGain(); xg.gain.value = 0.7; x.buffer = S.sfxBuf; x.connect(xg); xg.connect(master); x.start(now, from); S.nodes.push(x); }
    if (S.musicBuf && S.doc.reel.mood !== "none" && from < S.musicBuf.duration) { const m = AC.createBufferSource(); m.buffer = S.musicBuf; m.connect(mg); m.start(now, from); S.nodes.push(m); }
    const A = S.audio;
    if (S.voiceBuf && A && A.voice && A._key === audioKey() && S.doc.reel.voice !== "none") {
      const vg = AC.createGain(); vg.gain.value = 1.15; vg.connect(master);
      S.T.scenes.forEach((x, i) => {
        const a = A.voice.starts[i], b = A.voice.starts[i + 1] ?? A.voice.duration;
        const lead = i === 0 ? LEAD : 0;
        const len = Math.min(b - a, Math.max(0.1, x.dur - lead)), s0 = x.start + lead, s1 = s0 + len;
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
      if (inScene) { const want = NKR.videoTime(x, S.t - x.start, el.duration); if (seekOnly || Math.abs(el.currentTime - want) > 0.3) { el.currentTime = want; el.onseeked = () => { if (!S.playing) drawReel(); }; } if (!seekOnly && S.playing && el.paused) el.play().catch(() => {}); }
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
  const TRANS = [["cut", "Cut"], ["whip", "Whip"], ["flash", "Flash"], ["zoom", "Zoom"], ["fade", "Fade"], ["slide", "Push"], ["wipe", "Wipe"]];
  const PACES = [["cinematic", "Cinematic"], ["punchy", "Fast cuts"], ["story", "Story"]];
  const GRADES = [["filmic", "Filmic"], ["warm", "Warm"], ["moody", "Moody"], ["vibrant", "Vibrant"], ["clean", "Natural"], ["mono","Mono"], ["vintage","Vintage"], ["pastel","Pastel"], ["teal","Cool"]];
  const VIS = [["color", "Colour"], ["image", "Photo"], ["product", "Product"], ["video", "Video"], ["piece", "Object"]];
  const MOODS = [["upbeat", "Upbeat"], ["playful", "Playful"], ["warm", "Warm"], ["dramatic", "Dramatic"], ["none", "No music"]];
  function inspectScene() {
    const R = S.doc.reel, k = S.scene, x = R.scenes[k];
    const voiceOpts = `<option value="auto" ${R.voice === "auto" ? "selected" : ""}>Best for the language</option>` + Object.entries(S.voices).map(([id, n]) => `<option value="${id}" ${R.voice === id ? "selected" : ""}>${esc(n)}</option>`).join("") + `<option value="none" ${R.voice === "none" ? "selected" : ""}>No voice-over</option>`;
    const global = `
      <div class="sec">Whole reel</div>
      <div class="rd-editor" id="reelTools"></div>
      <p class="hint" id="reelReview"></p>
      <label class="fld"><span>Voice</span><select id="rVoice">${voiceOpts}</select></label>
      <div class="fld"><span>Music</span></div><div class="chips in" id="rMood">${MOODS.map(([m, n]) => `<button data-m="${m}" class="${R.mood === m ? "on" : ""}">${n}</button>`).join("")}</div>
      <div class="fld"><span>Edit style</span></div><div class="chips in" id="rPace">${PACES.map(([p, n]) => `<button data-p="${p}" class="${(R.pace || "cinematic") === p ? "on" : ""}">${n}</button>`).join("")}</div>
      <div class="fld"><span>Colour grade</span></div><div class="chips in" id="rGrade">${GRADES.map(([g, n]) => `<button data-g="${g}" class="${(R.grade || "filmic") === g ? "on" : ""}">${n}</button>`).join("")}</div>
      <label class="tog">Highlight words as they're spoken <input type="checkbox" id="rCap" ${R.captions !== false ? "checked" : ""}></label>
      <label class="tog">Subtitles for the voice-over <input type="checkbox" id="rSubs" ${R.subs ? "checked" : ""}></label>
      <label class="tog">Story progress bars <input type="checkbox" id="rBars" ${R.bars !== false ? "checked" : ""}></label>
      <label class="fld"><span>End card line</span><input type="text" id="rEnd" value="${esc(R.end.line)}" maxlength="80"></label>
      <label class="fld"><span>Button on the end card</span><input type="text" id="rCta" value="${esc(R.end.cta)}" maxlength="30"></label>
      <div class="row-acts">${(S.aiVideo || S.stockVideo) ? `<button class="b b-sm" id="rAiVids">Fill with video clips</button>` : ""}<button class="b b-main b-sm" id="rExport">Render &amp; download MP4</button></div>`;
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
      <div class="rd-editor" id="sceneCamera"></div>
      ${a?.video && Number.isFinite(x.visual.offset) ? `<p class="hint">Auto cut &middot; ${esc(a.title || a.credit)} &middot; starts at ${x.visual.offset.toFixed(2)}s</p>` : ""}
      <p class="hint">${esc(x.action || x.broll || "")}</p>
      <div class="chips in" id="sVis">${VIS.filter(([v]) => v !== "piece" || (NKR.isWorld(S.doc) && (S.doc.posts || []).length)).map(([v, n]) => `<button data-v="${v}" class="${(x.visual || {}).type === v ? "on" : ""}">${n}</button>`).join("")}</div>
      ${(x.visual || {}).type === "piece" ? `<label class="fld"><span>Which one</span><select id="sPiece">${S.doc.posts.map((p, j) => `<option value="${j}" ${j === x.visual.post ? "selected" : ""}>${esc((NKR.FORMS[NKR.formOf(S.doc, p, 0)] || {}).name || p.type)}: ${esc((p.title || "").replace(/\*/g, "").slice(0, 34))}</option>`).join("")}</select></label>` : ""}
      ${!["color", "piece"].includes((x.visual || {}).type) ? `<div class="pic"><div class="th-img ${a && a.kind === "cutout" ? "cut" : ""}" style="${a && !a.video ? `background-image:url('${a.url}')` : ""}">${a && a.video ? `<video src="${a.url}" muted style="width:100%;height:100%;object-fit:cover;border-radius:10px"></video>` : ""}</div><div class="acts"><button class="b b-sm" id="sPick">${a ? "Change" : "Choose"} ${(x.visual || {}).type === "video" ? "clip" : "picture"}</button></div></div>` : ""}
      <div class="sec">Text animation</div>
      <div class="chips in" id="sAnim">${ANIMS.map(([v, n]) => `<button data-v="${v}" class="${x.anim === v ? "on" : ""}">${n}</button>`).join("")}</div>
      <div class="sec">Transition in</div>
      <div class="chips in" id="sTr">${(NKR.isWorld(S.doc) ? TRANS.concat([["tear", "Paper tear"], ["page", "Page turn"], ["iris", "Circle"], ["blinds", "Shutters"], ["stamp", "Stamp"], ["shift", "Print shift"]]) : TRANS).map(([v, n]) => `<button data-v="${v}" class="${x.transition === v ? "on" : ""}">${n}</button>`).join("")}</div>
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
      x.stock_auto = false; delete x.wants; delete x.stock_query;
      x.visual = { type: v, asset: v === "product" ? (S.doc.library.find((q) => q.kind === "cutout") || S.doc.library.find((q) => q.kind === "product") || {}).id : v === "image" ? (x.visual && x.visual.asset && !asset(x.visual.asset)?.video ? x.visual.asset : (S.doc.library.find((q) => !q.video && q.kind !== "logo") || {}).id) : v === "video" ? (S.doc.library.find((q) => q.video) || {}).id : null };
      if (v === "piece") x.visual = { type: "piece", post: k % S.doc.posts.length };
      if ((v === "video" || v === "product" || v === "image") && !x.visual.asset) openDrawer({ type: "scene", k }, v === "video" ? "video" : v === "product" ? "up" : "lib");
      redraw(); inspect(); };
    if ($("#sPiece")) $("#sPiece").onchange = (e) => { x.visual.post = +e.target.value; redraw(); };
    if ($("#sPick")) $("#sPick").onclick = () => openDrawer({ type: "scene", k }, (x.visual || {}).type === "video" ? "video" : "lib");
    $("#sAnim").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; x.anim = b.dataset.v; redraw(); inspect(); S.t = S.T.scenes[k].start + 0.01; play(); };
    $("#sTr").onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; x.transition = b.dataset.v; redraw(); inspect(); S.t = Math.max(0, S.T.scenes[k].start - 0.6); play(); };
    $("#sAdd").onclick = () => { R.scenes.splice(k + 1, 0, { id: uid("sc"), text: "New *scene*", vo: "New scene", dur: null, visual: { type: "color" }, anim: "pop", transition: "slide" }); S.scene = k + 1; redraw(true); inspect(); };
    $("#sDup").onclick = () => { R.scenes.splice(k + 1, 0, JSON.parse(JSON.stringify(Object.assign({}, x, { id: uid("sc") })))); S.scene = k + 1; redraw(true); inspect(); };
    $("#sDel").onclick = () => { note(true); H.t = 0; R.scenes.splice(k, 1); S.scene = Math.max(0, k - 1); redraw(true); inspect(); removed("Scene"); };
    $("#sAi").onclick = async (e) => {
      const b = e.target.closest("[data-rw]"); if (!b) return; b.classList.add("busy"); const old = b.textContent; b.textContent = "Writing…";
      try { const r = await post(`/api/runs/${RUN}/editor/rewrite`, { piece: { text: x.text, vo: x.vo }, instruction: b.dataset.rw + ". 'text' is shown on screen (max 8 words), 'vo' is spoken." }); x.text = r.text; x.vo = same ? r.text.replace(/\*/g, "") : r.vo; redraw(true); inspect(); }
      catch (err) { toast(err.message); b.classList.remove("busy"); b.textContent = old; }
    };
    bindGlobal();
  }
  function bindGlobal() {
    const R = S.doc.reel;
    const panel = $("#reelTools"), rd = window.ReelDirection;
    const change = () => { save(); requestAudio(0); renderTimeline(); drawReel(); inspect(); };
    rd.styles.then(styles => {
      if (!panel.isConnected) return;
      const names = Object.fromEntries(Object.entries(styles).map(([k,p]) => [k,p.name]));
      panel.append(rd.menu("style","Film style",names,R.style));
      for (const [key,value] of [["camera",R.cameraMove],["type",R.typography],["seconds",R.target || 0]]) {
        panel.append(rd.menu(key,...rd.fields[key],value));
      }
      panel.onchange = e => {
        const key = e.target.dataset.option, val = e.target.value;
        if (key === "style") {
          const p = styles[val];
          if (!p) { delete R.style; R.cameraMove = "auto"; R.typography = "brand"; }
          else {
            Object.assign(R,{style:val, cameraMove:p.camera, typography:p.type, mood:p.music,
              grade:p.grade, pace:p.pace, captions:p.type==="spoken", letterbox:false});
            R.scenes.forEach((s,i) => {
              s.transition = i ? p.cuts[(i-1)%p.cuts.length] : "cut";
              s.anim = p.type==="bold" ? "zoom" : p.type==="spoken" ? "pop" : "slide";
            });
          }
        } else if (key === "seconds") R.target = Number(val);
        else if (key === "camera") R.cameraMove = val;
        else R.typography = val;
        if (!R.style && key !== "style") R.style = "custom";
        change();
      };
    });
    const sceneTools = $("#sceneCamera"), shot = R.scenes[S.scene];
    if (sceneTools && shot) {
      sceneTools.append(rd.menu("move", "Camera for this shot", rd.fields.camera[1], shot.move));
      sceneTools.onchange = e => { shot.move = e.target.value; save(); drawReel(); };
    }
    const review = () => {
      const T = timeline(), notes = R.stock_notice ? [R.stock_notice] : [];
      if (R.target && T.total > R.target + .2) notes.push("Shorten narration or manual shots to meet the target.");
      T.scenes.forEach(({s,dur},i) => {
        if (s.visual?.asset && s.visual.asset === R.scenes[i-1]?.visual?.asset) notes.push("Repeated footage at shot "+(i+1)+".");
        if ((s.text || "").length > dur*19 && R.typography !== "none") notes.push("Dense text at shot "+(i+1)+".");
        if ((s.wants === "video" || s.stock_auto) && s.visual?.type !== "video") notes.push("Shot "+(i+1)+" uses a still or graphics.");
      });
      return T.total.toFixed(1)+" s / "+T.scenes.length+" shots. "+notes.join(" ");
    };
    $("#reelReview").textContent = review();
    S.review = review;
    $("#rVoice").onchange = (e) => { R.voice = e.target.value; save(); requestAudio(0); };
    $("#rMood").onclick = (e) => { const b = e.target.closest("[data-m]"); if (!b) return; R.mood = b.dataset.m; save(); requestAudio(0); inspect(); };
    $("#rPace").onclick = (e) => {
      const b = e.target.closest("[data-p]"); if (!b) return;
      const p = b.dataset.p; R.pace = p;
      const roleTr = { hook: "cut", conflict: "whip", escalation: "whip", twist_hero: "flash", payoff: "zoom", tagline: "fade" };
      (R.scenes || []).forEach((s, idx) => {
        if (idx === 0) s.transition = "cut";
        else if (p === "punchy") s.transition = ["whip", "flash", "zoom", "cut"][idx % 4];
        else if (p === "story") s.transition = ["fade", "zoom", "fade", "slide"][idx % 4];
        else s.transition = roleTr[s.role] || ["whip", "zoom", "fade"][idx % 3];
      });
      save(); requestAudio(0); drawReel(); inspect();
    };
    $("#rGrade").onclick = (e) => { const b = e.target.closest("[data-g]"); if (!b) return; R.grade = b.dataset.g; save(); drawReel(); inspect(); };
    $("#rCap").onchange = (e) => { R.captions = e.target.checked; save(); drawReel(); };
    $("#rSubs").onchange = (e) => { R.subs = e.target.checked; save(); drawReel(); };
    $("#rBars").onchange = (e) => { R.bars = e.target.checked; save(); drawReel(); };
    $("#rEnd").oninput = (e) => { R.end.line = e.target.value; save(); renderTimeline(); };
    $("#rCta").oninput = (e) => { R.end.cta = e.target.value; save(); drawReel(); };
    $("#rExport").onclick = exportReel;
    if ($("#rAiVids")) {
      $("#rAiVids").onclick = async () => {
        const b = $("#rAiVids"); b.disabled = true; const old = b.textContent; b.textContent = "Loading video clips…";
        try {
          await flush();
          const before = new Map(R.scenes.map(s => [s.id, JSON.stringify(s)]));
          const durs = timeline().scenes.map(x => x.dur);
          const r = await post(`/api/runs/${RUN}/editor/reel/ai_videos`, { durs });
          let count = 0;
          for (const shot of r.doc.reel.scenes) {
            const current = S.doc.reel.scenes.find(s => s.id === shot.id);
            const clip = r.added.find(a => a.id === shot.visual?.asset);
            if (!current || !clip || before.get(shot.id) !== JSON.stringify(current)) continue;
            if (!asset(clip.id)) S.doc.library.push(clip);
            Object.assign(current, { visual: shot.visual, focus: shot.focus, stock_query: shot.stock_query });
            delete current.wants;
            count++;
          }
          save(); renderTimeline(); inspect(); syncVideos(true);
          toast(count ? `Added ${count} moving video clip(s)` : "No new matching footage found");
        } catch (err) { toast(err.message, 4500); }
        if ($("#rAiVids")) { $("#rAiVids").disabled = false; $("#rAiVids").textContent = old; }
      };
    }
  }

  // ------------------------------------------------------------------ export the reel (record canvas + mixed audio, or render via studio camera)
  async function serverRenderReel(ov) {
    $("#ovTitle").textContent = "Rendering on studio server…";
    $("#ovBar").style.width = "18%";
    $("#ovNote").textContent = "Building your MP4 cleanly in the background — usually 15–40 seconds.";
    await api(`/api/runs/${RUN}/editor`, { method: "PUT", body: JSON.stringify(S.doc), headers: { "Content-Type": "application/json" } });
    const { job_id } = await post(`/api/runs/${RUN}/editor/reel`, {});
    let outUrl = null;
    await new Promise((resolve, reject) => {
      const es = new EventSource(`/api/jobs/${job_id}/events`);
      es.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "reel" && msg.data?.url) {
            outUrl = msg.data.url;
            $("#ovBar").style.width = "95%";
          } else if (msg.type === "done") {
            es.close(); resolve();
          } else if (msg.type === "error") {
            es.close(); reject(new Error(msg.data?.msg || "Server render failed"));
          }
        } catch (_) {}
      };
      es.onerror = () => { es.close(); if (outUrl) resolve(); else reject(new Error("Lost connection during render")); };
    });
    if (!outUrl) throw new Error("No reel file was produced.");
    const name = `${fileBase()}-reel.mp4`;
    $("#ovBar").style.width = "100%";
    $("#ovTitle").textContent = "Your reel is ready";
    $("#ovNote").innerHTML = `<a class="b b-main" href="${outUrl}" download="${esc(name)}">Download MP4</a> <button class="b" id="ovClose">Close</button>`;
    $("#ovClose").onclick = () => (ov.hidden = true);
    const a = document.createElement("a"); a.href = outUrl; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  async function exportReel() {
    const ov = $("#renderOv"); ov.hidden = false;
    $("#ovTitle").textContent = "Preparing your reel"; $("#ovBar").style.width = "0%";
    $("#ovNote").textContent = "Loading voice, music, and video clips…";
    try {
      await ensureAudio();
      pause(); S.T = timeline();
      if (!window.MediaRecorder) { await serverRenderReel(ov); return; }

      $("#ovTitle").textContent = "Rendering your reel";
      $("#ovNote").textContent = "Keep this tab open - we record the edit in real time.";
      const cv = reelCv(), mini = $("#ovCv"); mini.width = 180; mini.height = Math.round(180 * cv.height / cv.width);
      const AC = ac(); await AC.resume();
      const dest = AC.createMediaStreamDestination();
      // Keep a continuous near-silent signal in the audio stream so Chromium's MediaRecorder muxer never stalls with 0 bytes
      const keepOsc = AC.createOscillator(), keepGain = AC.createGain();
      keepGain.gain.value = 0.00001;
      keepOsc.connect(keepGain); keepGain.connect(dest); keepOsc.start();

      const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
      const types = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4"];
      const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) || "";
      const opts = { videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000 };
      if (mime) opts.mimeType = mime;
      const rec = new MediaRecorder(stream, opts);
      const chunks = [];
      let recErr = null;
      rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
      rec.onerror = (e) => { recErr = e.error || new Error("MediaRecorder failed"); };
      const done = new Promise((r) => (rec.onstop = r));
      const tick = setInterval(() => {
        $("#ovBar").style.width = `${Math.min(100, (S.t / S.T.total) * 100)}%`;
        mini.getContext("2d").drawImage(cv, 0, 0, mini.width, mini.height);
      }, 120);

      S.t = 0; drawReel();
      rec.start(250);
      await new Promise((r) => setTimeout(r, 150));
      S.onEnd = () => {
        S.onEnd = null;
        setTimeout(() => { try { keepOsc.stop(); } catch (_) {} if (rec.state !== "inactive") rec.stop(); }, 250);
      };
      play([AC.destination, dest]);
      await done; clearInterval(tick); pause();
      try { keepOsc.stop(); } catch (_) {}
      stream.getTracks().forEach((t) => t.stop());

      const blob = new Blob(chunks, { type: mime || "video/webm" });
      if (recErr || blob.size < 2048) {
        await serverRenderReel(ov);
        return;
      }

      $("#ovTitle").textContent = "Finishing the MP4…"; $("#ovBar").style.width = "100%";
      $("#ovNote").textContent = "Making it Instagram-ready (H.264, loudness-matched).";
      const ext = (mime || "").includes("mp4") ? "mp4" : "webm";
      const fd = new FormData(); fd.append("file", blob, `take.${ext}`);
      const r = await post(`/api/runs/${RUN}/editor/export`, fd);
      $("#ovTitle").textContent = "Your reel is ready";
      $("#ovNote").innerHTML = `<a class="b b-main" href="${r.url}" download="${esc(r.name)}">Download MP4</a> <button class="b" id="ovClose">Close</button>`;
      $("#ovClose").onclick = () => (ov.hidden = true);
      const a = document.createElement("a"); a.href = r.url; a.download = r.name; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) {
      try {
        await serverRenderReel(ov);
      } catch (srvErr) {
        $("#ovTitle").textContent = "Couldn't finish the MP4";
        $("#ovNote").innerHTML = `${esc(srvErr.message || e.message)} <button class="b" id="ovClose">Close</button>`;
        $("#ovClose").onclick = () => (ov.hidden = true);
      }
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
    return `<div class="gi ${a.kind === "cutout" || a.kind === "logo" ? "cut" : ""}" data-id="${a.id}" style="${a.video ? "" : `background-image:url('${a.url}')`}">${a.video ? `<video src="${a.url}" muted preload="metadata"></video>` : ""}<span class="tag">${{ cutout: "Your product · cut-out", product: "Your product", ai: "AI photo", stock: "Real photo", shoot: "Photoshoot", site: "Your website", photo: "Your upload", video: "Clip", logo: "Logo" }[a.kind] || a.kind}</span>${a.credit && a.kind === "stock" ? `<span class="cr">${esc(a.credit)}</span>` : ""}${!a.video && a.kind !== "cutout" && a.kind !== "logo" ? `<button class="mini" data-cut="${a.id}">Cut out</button>` : ""}${extra}</div>`;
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
        <p class="note">${S.stockVideo ? "Professional photos, free to use in ads." : "Community photos. Quality varies, so pick carefully. Keep the photographer's credit when you post."}</p><div id="sRes"></div>`;
      $("#sForm").onsubmit = (e) => { e.preventDefault(); search($("#sQ").value, false); };
      search(q, false);
    }
    if (t === "video") {
      const s = (S.doc.reel.scenes || [])[S.scene] || {};
      const vPrompt = s.action || s.broll || `${S.doc.brand.name}: ${(s.text || "").replace(/\*/g, "")}`;
      const aiBox = S.aiVideo ? `
        <p class="note">Generate a <b>moving AI video clip</b> via fal.ai (real people, action, natural light) for this Reel scene.</p>
        <textarea id="aiVidP" rows="3">${esc(vPrompt)}</textarea>
        <div style="margin:6px 0 14px"><button class="b b-sm b-main" id="aiVidGo">Generate AI clip (9:16)</button> <span class="dim" id="aiVidState" style="font-size:13px;margin-left:8px"></span></div>` : "";
      if (!S.stockVideo && !S.aiVideo) { body.innerHTML = `<p class="note">Video clips aren't available here yet. Use your photos, your product or a colour for this scene.</p>${lib.filter((a) => a.video).length ? `<div class="grid">${lib.filter((a) => a.video).map((a) => tile(a)).join("")}</div>` : ""}`; return; }
      const q = (S.doc.queries && S.doc.queries[0]) || S.doc.brand.name;
      const stockBox = S.stockVideo ? `<form class="srch" id="sForm"><input id="sQ" value="${esc(q)}" placeholder="Search video clips"><button class="b b-sm">Search</button></form><div id="sRes"></div>` : (lib.filter((a) => a.video).length ? `<p class="sh-l">Existing video clips</p><div class="grid">${lib.filter((a) => a.video).map((a) => tile(a)).join("")}</div>` : "");
      body.innerHTML = aiBox + stockBox;
      if ($("#aiVidGo")) {
        $("#aiVidGo").onclick = async () => {
          $("#aiVidGo").disabled = true; $("#aiVidState").textContent = "Generating video… (30-90s)";
          try {
            const a = await post("/api/library/ai_video", { prompt: $("#aiVidP").value, aspect: S.doc.reel.aspect || "9:16" });
            if (a.error) throw new Error(a.message || "Could not generate AI video.");
            addAsset(a); use(a); toast("AI video clip added");
          } catch (e) { if ($("#aiVidState")) $("#aiVidState").textContent = e.message; }
          if ($("#aiVidGo")) $("#aiVidGo").disabled = false;
        };
      }
      if (S.stockVideo && $("#sForm")) {
        $("#sForm").onsubmit = (e) => { e.preventDefault(); search($("#sQ").value, true); };
        search(q, true);
      }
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
    if (t === "shoot") {
      const cuts = (S.doc.library || []).filter((a) => a.kind === "cutout");
      const SC = [["studio", "Studio"], ["desk", "Desk"], ["kitchen", "Kitchen"], ["cafe", "Cafe"], ["festive", "Festive"], ["outdoor", "Outdoor"], ["gym", "Gym"], ["bathroom", "Bathroom"]];
      if (!cuts.length) { body.innerHTML = `<p class="note">The photoshoot puts <b>your real product</b> into a new scene. First add a product photo in the Upload tab - we cut it out automatically - then come back here.</p><button class="b b-sm" id="goUp">Upload a product photo</button>`; $("#goUp").onclick = (e) => { e.stopPropagation(); drTab("up"); }; return; }
      S.shoot = S.shoot || { scene: "studio" };
      if (!asset(S.shoot.cut)) S.shoot.cut = cuts[cuts.length - 1].id;
      body.innerHTML = `<p class="note">AI paints only the set. Your product is the real photo, placed on top with a soft shadow, so the pack, logo and colours stay exactly right.</p>
        <p class="sh-l">Product</p>
        <div class="grid sh-cuts">${cuts.map((a) => `<button class="gi cut ${a.id === S.shoot.cut ? "on" : ""}" data-shc="${a.id}" style="background-image:url('${a.url}')" aria-label="Use this product"></button>`).join("")}</div>
        <p class="sh-l">Scene</p>
        <div class="chips sh-sc">${SC.map(([k, n]) => `<button data-shs="${k}" class="${k === S.shoot.scene ? "on" : ""}">${n}</button>`).join("")}</div>
        <textarea id="shP" placeholder="Or describe your own set, e.g. a wooden breakfast table with a steel tiffin, morning light"></textarea>
        <button class="b b-sm b-main" id="shGo">Shoot it</button> <span class="dim" id="shState" style="font-size:13px;margin-left:8px"></span>`;
      $$("[data-shc]", body).forEach((b) => b.onclick = (e) => { e.stopPropagation(); S.shoot.cut = b.dataset.shc; $$("[data-shc]", body).forEach((x) => x.classList.toggle("on", x === b)); });
      $$("[data-shs]", body).forEach((b) => b.onclick = (e) => { e.stopPropagation(); S.shoot.scene = b.dataset.shs; $$("[data-shs]", body).forEach((x) => x.classList.toggle("on", x === b)); });
      $("#shGo").onclick = async (e) => {
        e.stopPropagation();
        const go = $("#shGo"); go.disabled = true; $("#shState").textContent = "Shooting… (about 20-40 seconds)";
        const ask = () => post("/api/library/photoshoot", { cutout_url: asset(S.shoot.cut).url, scene: $("#shP").value.trim() || S.shoot.scene, aspect: S.tab === "reel" ? "9:16" : S.doc.look.aspect });
        try {
          let a = await ask();
          if (a.error) { $("#shState").textContent = `The free photo studio is busy - retrying in ${a.wait}s…`; await new Promise((r) => setTimeout(r, a.wait * 1000)); a = await ask(); }
          if (a.error) throw new Error("Still busy - try again in a minute.");
          addAsset(a); use(a); toast("Photoshoot added to your library");
        } catch (err) { if ($("#shState")) $("#shState").textContent = err.message; }
        if ($("#shGo")) go.disabled = false;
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
    if (p.type === "scene") { const x = S.doc.reel.scenes[p.k]; const type = a.video ? "video" : (x.visual || {}).type === "product" || a.kind === "cutout" ? "product" : "image"; x.visual = { type, asset: a.id }; x.stock_auto = false; delete x.wants; delete x.stock_query; NKR.image(a.video ? null : a.url).then(() => { save(); renderTimeline(); inspect(); syncVideos(true); }); }
    if (p.type === "product") { placeProduct(a); }
    closeDrawer();
  }

  init();
})();
