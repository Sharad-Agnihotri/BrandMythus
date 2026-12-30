/* "Start a project" on the home page: a glass panel that asks the brief one question at a time,
   then hands the answers to the Studio (its saved-draft format), which fills them in and carries on. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const VIBES = [["absurd", "Funny"], ["relatable", "Relatable"], ["nostalgic", "Nostalgic"], ["roast", "Savage"], ["dramatic", "Dramatic"], ["wholesome", "Warm"]];
  const LANGS = ["English", "Hindi", "Tamil", "Telugu", "Bengali", "Marathi", "Kannada", "Malayalam", "Gujarati"];
  const STEPS = [
    { k: "brand", q: "What's your brand called?", hint: "Just the name people know you by.", ph: "e.g. Kettlr", max: 60, need: true },
    { k: "product", q: "What do you sell?", hint: "Say it simply, the way you'd tell a friend.", ph: "e.g. a smart electric kettle", max: 200, need: true },
    { k: "truth", q: "Why do people choose you?", hint: "The one thing that makes you better. Only true facts.", ph: "e.g. boils water in 60 seconds and turns itself off", max: 160, need: true },
    { k: "audience", q: "Who buys it?", hint: "Optional. It helps us speak to the right people.", ph: "e.g. students and young professionals", max: 120 },
    { k: "website", q: "Do you have a website?", hint: "Optional. We read it to pick up your colours, fonts and logo.", ph: "e.g. kettlr.com", max: 300 },
    { k: "language", q: "Which language should we write in?", hint: "You can change this later.", pick: LANGS },
    { k: "logo", q: "Add your logo.", hint: "Optional. It goes on every post, and we take your brand colour from it. PNG works best.", up: "logo" },
    { k: "photos", q: "Add photos of your product.", hint: "Optional, but it makes the biggest difference: real photos make posts look real. Selling an app or software? Add screenshots of it. Up to 4.", up: "product" },
    { k: "tone", q: "What's the vibe?", hint: "Pick one or more. This sets how your posts sound.", multi: VIBES },
    { k: "look", q: "How should your posts look?", hint: "Optional, but it decides the style. Describe it in your own words.", ph: "e.g. Overhead shot of the cup on a cream linen table, morning shadows, forest green serif headline at the top. No stickers.", max: 300, long: true },
  ];
  const FIELDS = ["brand", "product", "truth", "audience", "price", "proof", "offer", "website", "language", "inspiration", "look", "always", "never", "color", "humour", "premium"];
  const EXTRA_LABELS = [["price", "Price"], ["proof", "Proof"], ["offer", "Current offer"], ["inspiration", "Inspiration"], ["color", "Brand colour"], ["always", "Always include"], ["never", "Never say"]];
  const ans = { language: "English", tone: ["relatable"] };
  const up = { logo_id: "", logoUrl: "", product_ids: [], productUrls: [], busy: 0 };  // uploaded files, kept on our server
  let extra = { bid: "", loadedBrand: "", types: [], styles: [], classic: false, photo: ["product"] };
  try {
    const d = JSON.parse(localStorage.getItem("bm_draft") || "null");
    if (d && d.f) {
      FIELDS.forEach((k) => { if (d.f[k] != null && d.f[k] !== "") ans[k] = String(d.f[k]); });
      if ((d.tone || []).length) ans.tone = d.tone;
      if (d.s0) {
        if (d.s0.logo_id || d.s0.logoUrl) { up.logo_id = d.s0.logo_id || ""; up.logoUrl = d.s0.logoUrl || ""; }
        if ((d.s0.product_ids || []).length) { up.product_ids = [...d.s0.product_ids]; up.productUrls = [...(d.s0.productUrls || [])]; }
      }
      extra = { ...extra, types: d.types || [], styles: d.styles || [], classic: !!d.classic, photo: d.photo || ["product"] };
    }
  } catch (_) {}

  document.body.insertAdjacentHTML("beforeend", `
    <div class="start" id="start" hidden>
      <div class="start-scrim" data-close></div>
      <div class="start-box glass" role="dialog" aria-modal="true" aria-labelledby="startQ">
        <div class="start-top">
          <span class="start-count" id="startCount"></span>
          <button type="button" class="start-x" data-close aria-label="Close">✕</button>
        </div>
        <div class="start-bar"><i id="startBar"></i></div>
        <form id="startForm" novalidate>
          <label class="start-q" id="startQ" for="startIn"></label>
          <p class="start-hint" id="startHint"></p>
          <div id="startField"></div>
          <p class="start-err" id="startErr" role="alert"></p>
          <div class="start-act">
            <button type="button" class="start-back" id="startBack">Back</button>
            <span class="start-gap"></span>
            <button type="button" class="start-skip" id="startSkip">Skip</button>
            <button type="submit" class="pill" id="startNext">Continue</button>
          </div>
        </form>
      </div>
    </div>`);
  const box = $("#start");
  let i = 0, opener = null;
  let prevBrands = null, prevErr = "", prevLoading = false, prevOpen = false, prevQuery = "", pickingBid = "";

  const has = (kind) => (kind === "logo" ? !!(up.logo_id || up.logoUrl) : up.product_ids.length > 0);
  const sumUp = (kind) => {
    if (kind === "logo") {
      if (!up.logo_id && !up.logoUrl) return "Skipped";
      return up.logoUrl ? `Added<span class="start-sum-imgs"><img src="${esc(up.logoUrl)}" alt=""></span>` : "Added";
    }
    if (!up.product_ids.length) return "Skipped";
    const label = `${up.product_ids.length} photo${up.product_ids.length > 1 ? "s" : ""} added`;
    return up.productUrls.length ? `${label}<span class="start-sum-imgs">${up.productUrls.map((u) => `<img src="${esc(u)}" alt="">`).join("")}</span>` : label;
  };
  function drop(kind) { // a glass drop zone: tap to choose, or drag files on
    const urls = kind === "logo" ? (up.logoUrl ? [up.logoUrl] : []) : up.productUrls;
    return `<label class="start-drop ${urls.length ? "has" : ""}" tabindex="0">
      <input type="file" accept="image/*" ${kind === "product" ? "multiple" : ""} hidden data-up="${kind}">
      ${urls.length ? `<span class="start-thumbs">${urls.map((u) => `<img src="${esc(u)}" alt="">`).join("")}</span>` : ""}
      <span class="start-dz"><b>${urls.length ? (kind === "logo" ? "Change logo" : "Change photos") : (kind === "logo" ? "Choose your logo" : "Choose photos")}</b><small>${up.busy ? "Uploading…" : "or drag them here"}</small></span>
    </label>${urls.length ? `<button type="button" class="start-clear" data-clear="${kind}">Remove</button>` : ""}`;
  }
  async function send(files, kind) {
    files = [...files].filter((f) => f.type.startsWith("image/")).slice(0, kind === "logo" ? 1 : 4);
    if (!files.length) return;
    up.busy++; draw();
    const got = [];
    let err = "";
    for (const f of files) {
      const fd = new FormData(); fd.append("file", f);
      try {
        const r = await fetch(`/api/upload/${kind}`, { method: "POST", body: fd });
        if (!r.ok) throw new Error();
        got.push(await r.json());
      } catch (_) { err = `${f.name} couldn't be uploaded. Try a PNG or JPG.`; }
    }
    up.busy--;
    if (got.length && kind === "logo") { up.logo_id = got[0].id; up.logoUrl = got[0].url; }
    if (got.length && kind === "product") { up.product_ids = got.map((g) => g.id); up.productUrls = got.map((g) => g.url); }
    draw(); $("#startErr").textContent = err;
  }

  async function loadBrands(force = false) {
    if (prevLoading || (prevBrands !== null && !force)) return;
    prevLoading = true; prevErr = ""; updatePrevUI();
    try {
      const r = await fetch("/api/brands");
      if (!r.ok) throw new Error();
      const data = await r.json();
      prevBrands = Array.isArray(data) ? data : [];
    } catch (_) {
      prevErr = "Couldn't load previous brands.";
    } finally {
      prevLoading = false;
      updatePrevUI();
    }
  }
  function renderPrevList(panel) {
    const list = $("#startPrevList", panel);
    if (!list || !prevBrands) return;
    const q = prevQuery.trim().toLowerCase();
    const items = prevBrands.filter((b) => !q || (b.brand || "").toLowerCase().includes(q) || (b.product || "").toLowerCase().includes(q));
    list.innerHTML = items.length
      ? items.map((b) => {
          const ch = esc((b.brand || "?").trim().slice(0, 1).toUpperCase());
          const ico = b.logo ? `<img class="start-prev-ico" src="${esc(b.logo)}" alt="">` : `<span class="start-prev-ico">${ch}</span>`;
          const sub = pickingBid === b.id ? "Loading details…" : (b.product || "Saved brand");
          const tag = b.campaigns ? `<em class="start-prev-tag">${b.campaigns} ${b.campaigns === 1 ? "campaign" : "campaigns"}</em>` : "";
          return `<button type="button" class="start-prev-item${pickingBid === b.id ? " busy" : ""}" data-bid="${esc(b.id)}" ${pickingBid ? "disabled" : ""}>${ico}<span class="start-prev-txt"><strong>${esc(b.brand || "Untitled")}</strong><small>${esc(sub)}</small></span>${tag}</button>`;
        }).join("")
      : `<p class="start-prev-msg">No previous brand matches "${esc(prevQuery)}".</p>`;
  }
  function renderPrevPanel(panel) {
    if (prevLoading && prevBrands === null) { panel.innerHTML = `<p class="start-prev-msg">Loading previous brands…</p>`; return; }
    if (prevErr && !prevBrands) { panel.innerHTML = `<p class="start-prev-msg">${esc(prevErr)}</p>`; return; }
    if (!prevBrands || !prevBrands.length) { panel.innerHTML = `<p class="start-prev-msg">No previous brands saved yet.</p>`; return; }
    if (!$("#startPrevSearch", panel)) {
      panel.innerHTML = `<input class="start-in start-prev-search" id="startPrevSearch" type="search" placeholder="Search previous brands…" value="${esc(prevQuery)}" autocomplete="off"><div class="start-prev-list" id="startPrevList" role="list"></div>`;
    }
    renderPrevList(panel);
  }
  function updatePrevUI() {
    const row = $(".start-prev-row"), btn = $("#startPrevBtn"), meta = $("#startPrevMeta"), panel = $("#startPrevPanel");
    if (!btn || !panel) return;
    if (row) row.hidden = Array.isArray(prevBrands) && prevBrands.length === 0;
    btn.setAttribute("aria-expanded", String(prevOpen));
    btn.classList.toggle("on", prevOpen);
    if (meta) meta.textContent = prevLoading ? "Loading…" : prevBrands ? `(${prevBrands.length})` : "";
    panel.hidden = !prevOpen;
    if (prevOpen) renderPrevPanel(panel);
  }
  async function pickBrand(bid) {
    if (!bid || pickingBid) return;
    pickingBid = bid;
    $("#startErr").textContent = "";
    updatePrevUI();
    try {
      const r = await fetch(`/api/brands/${encodeURIComponent(bid)}/brief`);
      if (!r.ok) throw new Error();
      const k = await r.json();
      FIELDS.forEach((key) => { ans[key] = k[key] != null ? String(k[key]) : ""; });
      ans.language = k.language || "English";
      ans.tone = Array.isArray(k.tone) && k.tone.length ? [...k.tone] : ["relatable"];
      const card = (prevBrands || []).find((x) => x.id === bid);
      up.logo_id = k.logo_id || "";
      up.logoUrl = k.logo_url || (card && card.logo) || "";
      up.product_ids = Array.isArray(k.product_ids) ? [...k.product_ids] : [];
      up.productUrls = Array.isArray(k.product_urls) ? [...k.product_urls] : [];
      extra = {
        bid: k.id || bid,
        loadedBrand: ans.brand || "",
        types: Array.isArray(k.content_types) ? [...k.content_types] : [],
        styles: Array.isArray(k.styles) ? [...k.styles] : [],
        classic: !!k.classic,
        photo: k.photo_mode ? [k.photo_mode] : ["product"],
      };
      saveDraft(true);
      prevOpen = false;
      pickingBid = "";
      i = STEPS.length;
      draw();
    } catch (_) {
      pickingBid = "";
      $("#startErr").textContent = "Couldn't load that brand's details. Please try again.";
      updatePrevUI();
    }
  }

  function draw() {
    const done = i >= STEPS.length, s = STEPS[i];
    $("#startCount").textContent = done ? "All set" : `Question ${i + 1} of ${STEPS.length}`;
    $("#startBar").style.width = `${(Math.min(i, STEPS.length) / STEPS.length) * 100}%`;
    $("#startErr").textContent = "";
    $("#startBack").hidden = i === 0;
    if (done) {
      const fromSaved = !!(extra.loadedBrand && ans.brand === extra.loadedBrand);
      $("#startQ").textContent = "Here's what you told us.";
      $("#startHint").textContent = fromSaved
        ? "All saved details from your previous brand are filled in. Change anything or continue to make your ads."
        : "Next, we check what's trending on social media and in your industry. Then you choose when to make your posts.";
      const extraRows = EXTRA_LABELS.filter(([k]) => ans[k]).map(([k, label]) => `<div><dt>${esc(label)}</dt><dd>${esc(ans[k])}</dd></div>`).join("");
      const fmtRow = extra.types.length ? `<div><dt>Post formats</dt><dd>${esc(extra.types.join(", "))}</dd></div>` : "";
      $("#startField").innerHTML = `<dl class="start-sum">${STEPS.map((x, n) => `<div><dt>${esc(x.q)}</dt><dd>${x.up ? sumUp(x.up) : x.multi ? esc(ans.tone.map((v) => (VIBES.find((y) => y[0] === v) || [v, v])[1]).join(", ")) : esc(ans[x.k] || "Skipped")}</dd><button type="button" class="start-edit" data-go="${n}">Change</button></div>`).join("")}${extraRows}${fmtRow}</dl>`;
      $("#startSkip").hidden = true;
      $("#startNext").textContent = "Make my ads";
      $("#startNext").focus();
      return;
    }
    $("#startQ").textContent = s.q;
    $("#startHint").textContent = s.hint;
    const hasVal = s.up ? has(s.up) : !!(ans[s.k] && String(ans[s.k]).trim());
    $("#startSkip").hidden = !!s.need || !!s.pick || !!s.multi || hasVal;
    $("#startNext").textContent = "Continue";
    const prevBlock = s.k === "brand" ? `<div class="start-prev-row"><button type="button" class="start-prev-btn" id="startPrevBtn" aria-expanded="false"><span>Previous brands</span><small id="startPrevMeta"></small><i aria-hidden="true">▾</i></button></div><div class="start-prev-panel" id="startPrevPanel" hidden></div>` : "";
    $("#startField").innerHTML = (s.up ? drop(s.up) : s.multi
      ? `<div class="start-chips" role="group" aria-labelledby="startQ">${s.multi.map(([v, l]) => `<button type="button" aria-pressed="${ans.tone.includes(v)}" class="${ans.tone.includes(v) ? "on" : ""}" data-m="${v}">${esc(l)}</button>`).join("")}</div>`
      : s.long ? `<textarea class="start-in start-ta" id="startIn" maxlength="${s.max}" rows="3" placeholder="${esc(s.ph)}">${esc(ans[s.k] || "")}</textarea>`
      : s.pick
      ? `<div class="start-chips" role="radiogroup" aria-labelledby="startQ">${s.pick.map((v) => `<button type="button" role="radio" aria-checked="${ans[s.k] === v}" class="${ans[s.k] === v ? "on" : ""}" data-v="${esc(v)}">${esc(v)}</button>`).join("")}</div>`
      : `<input class="start-in" id="startIn" maxlength="${s.max}" placeholder="${esc(s.ph)}" value="${esc(ans[s.k] || "")}" autocomplete="off" ${s.k === "website" ? 'inputmode="url"' : ""}>`) + prevBlock;
    if (s.k === "brand") updatePrevUI();
    ($("#startIn") || $(".start-chips .on") || $(".start-chips button") || $(".start-drop")).focus();
  }

  function next() {
    if (i >= STEPS.length) return finish();
    const s = STEPS[i], inp = $("#startIn");
    if (s.multi && !ans.tone.length) { $("#startErr").textContent = "Pick at least one vibe."; return; }
    if (up.busy) { $("#startErr").textContent = "One moment, your photos are still uploading."; return; }
    if (inp) {
      const v = inp.value.trim();
      if (s.need && v.length < 2) { $("#startErr").textContent = "Please answer this one. It's needed to make your ads."; inp.focus(); return; }
      ans[s.k] = v;
    }
    i++; draw();
  }

  function saveDraft(freshBrand = false) {
    // the Studio's own saved-draft format: it opens with these answers already filled in
    const f = {}; FIELDS.forEach((k) => { f[k] = ans[k] || ""; });
    f.language = ans.language || "English";
    let old = null;
    try { old = JSON.parse(localStorage.getItem("bm_draft") || "null"); } catch (_) {}
    const same = !freshBrand && old && old.f && (old.f.brand || "").trim().toLowerCase() === f.brand.trim().toLowerCase();
    const draft = same ? { ...old, t: Date.now(), f: { ...old.f, ...f } }
      : { t: Date.now(), f, auto: true, tone: [], types: [...extra.types], photo: [...extra.photo], styles: [...extra.styles], classic: !!extra.classic, s0: {}, pick: "" };
    draft.tone = [...ans.tone];
    if (freshBrand) {
      draft.types = [...extra.types];
      draft.styles = [...extra.styles];
      draft.classic = !!extra.classic;
      draft.photo = [...extra.photo];
    }
    draft.s0 = { ...(draft.s0 || {}) };
    if (up.logo_id || up.logoUrl) { draft.s0.logo_id = up.logo_id; draft.s0.logoUrl = up.logoUrl; }
    else if (freshBrand) { delete draft.s0.logo_id; delete draft.s0.logoUrl; }
    if (up.product_ids.length) { draft.s0.product_ids = [...up.product_ids]; draft.s0.productUrls = [...up.productUrls]; }
    else if (freshBrand) { delete draft.s0.product_ids; delete draft.s0.productUrls; }
    try { localStorage.setItem("bm_draft", JSON.stringify(draft)); } catch (_) {}
  }

  function finish() {
    saveDraft(!!(extra.loadedBrand && ans.brand === extra.loadedBrand));
    location.href = "make.html";  // everything is answered: check the trends, then make the ads
  }

  function open(e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    opener = e.currentTarget;
    prevOpen = false; prevQuery = ""; pickingBid = "";
    loadBrands(true);
    i = 0;
    box.hidden = false;
    document.documentElement.classList.add("start-open");
    draw();
  }
  function close() {
    box.hidden = true;
    document.documentElement.classList.remove("start-open");
    opener?.focus({ preventScroll: true });
  }

  document.querySelectorAll('a.pill[href="studio.html"]').forEach((a) => a.addEventListener("click", open));
  $("#startForm").addEventListener("submit", (e) => { e.preventDefault(); next(); });
  $("#startBack").addEventListener("click", () => { if (i > 0) { i--; draw(); } });
  $("#startSkip").addEventListener("click", () => { if (!STEPS[i].up) ans[STEPS[i].k] = ""; i++; draw(); });
  box.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) return close();
    if (e.target.closest("#startPrevBtn")) { prevOpen = !prevOpen; if (prevOpen) loadBrands(); updatePrevUI(); if (prevOpen && $("#startPrevSearch")) $("#startPrevSearch").focus(); return; }
    const pb = e.target.closest("[data-bid]");
    if (pb) { pickBrand(pb.dataset.bid); return; }
    const m = e.target.closest("[data-m]");
    if (m) { const v = m.dataset.m; ans.tone = ans.tone.includes(v) ? ans.tone.filter((x) => x !== v) : [...ans.tone, v]; draw(); $(`[data-m="${v}"]`).focus(); return; }
    const chip = e.target.closest(".start-chips button");
    if (chip) { ans[STEPS[i].k] = chip.dataset.v; i++; draw(); return; }
    const clr = e.target.closest("[data-clear]");
    if (clr) { if (clr.dataset.clear === "logo") { up.logo_id = ""; up.logoUrl = ""; } else { up.product_ids = []; up.productUrls = []; } draw(); return; }
    const go = e.target.closest("[data-go]");
    if (go) { i = +go.dataset.go; draw(); }
  });
  box.addEventListener("input", (e) => {
    if (e.target.id === "startPrevSearch") { prevQuery = e.target.value; renderPrevList($("#startPrevPanel")); return; }
    if (e.target.id === "startIn" && STEPS[i]) {
      ans[STEPS[i].k] = e.target.value;
      const s = STEPS[i];
      if (!s.need && !s.pick && !s.multi && !s.up) $("#startSkip").hidden = !!e.target.value.trim();
    }
  });
  box.addEventListener("change", (e) => { if (e.target.dataset.up) send(e.target.files, e.target.dataset.up); });
  box.addEventListener("dragover", (e) => { const d = e.target.closest(".start-drop"); if (d) { e.preventDefault(); d.classList.add("over"); } });
  box.addEventListener("dragleave", (e) => { const d = e.target.closest(".start-drop"); if (d) d.classList.remove("over"); });
  box.addEventListener("drop", (e) => { const d = e.target.closest(".start-drop"); if (d) { e.preventDefault(); send(e.dataTransfer.files, d.querySelector("input").dataset.up); } });
  box.addEventListener("keydown", (e) => {
    const d = e.target.closest && e.target.closest(".start-drop");
    if (d && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); d.querySelector("input").click(); return; }
    if (e.key === "Escape") return close();
    if (e.key === "Tab") { // keep focus inside the panel
      const f = [...box.querySelectorAll("button:not([hidden]), input:not([hidden]), textarea, .start-drop")].filter((x) => x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });

  // Release the scroll lock on browser navigation and bfcache restores.
  addEventListener("pagehide", () => { if (!box.hidden) close(); });
  addEventListener("popstate", () => { if (!box.hidden) close(); });
})();
