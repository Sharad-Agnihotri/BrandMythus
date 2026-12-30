/* After "Make my ads": check social trends and the brand's world, then one button makes the posts and the video,
   then one way forward: the Edit Room, where everything can be changed and downloaded. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const safe = (u) => (/^(https?:)?\/\//i.test(u || "") || /^\//.test(u || "") ? u : "#");
  async function api(path, opts = {}) {
    const r = await fetch(path, { ...opts, headers: opts.body ? { "Content-Type": "application/json" } : {} });
    if (r.status === 401) { location.href = `/login.html?next=${encodeURIComponent(location.pathname)}`; throw new Error("login"); }
    if (!r.ok) { let m = ""; try { m = (await r.json()).detail; } catch (_) {} throw new Error(typeof m === "string" && m ? m : `Error ${r.status}`); }
    return r.json();
  }
  const show = (id) => $$(".mk-step").forEach((s) => { s.hidden = s.id !== id; });

  /* ---------- the brief, from the answers given on the home page ---------- */
  let d = null;
  try { d = JSON.parse(localStorage.getItem("bm_draft") || "null"); } catch (_) {}
  const job0 = (() => { try { return JSON.parse(sessionStorage.getItem("bm_make") || "null"); } catch (_) { return null; } })();
  if ((!d || !d.f || !d.f.brand) && !job0) { location.replace("index.html"); return; }
  const f = (d && d.f) || {}, s0 = (d && d.s0) || {};
  const brief = {
    brand: (f.brand || "").trim(), product: (f.product || "").trim(), truth: (f.truth || "").trim().replace(/\.$/, ""),
    audience: (f.audience || "").trim() || "people who would love this product", tone: (d && d.tone && d.tone.length) ? d.tone : ["relatable"],
    language: f.language || "English", market: "IN", direction: "", website: (f.website || "").trim(),
    logo_id: s0.logo_id || "", product_id: (s0.product_ids || [])[0] || "", product_ids: s0.product_ids || [],
    price: f.price || "", proof: f.proof || "", offer: f.offer || "", content_types: (d && d.types && d.types.length) ? d.types : ["product", "meme", "tips"],
    styles: [], classic: false, photo_mode: d?.photo?.[0] || "product", color: d?.auto ? "" : (f.color || ""), humour: f.humour !== "" && f.humour != null ? +f.humour : 55, premium: f.premium !== "" && f.premium != null ? +f.premium : 50,
    always: f.always || "", never: f.never || "", inspiration: f.inspiration || "", look: (f.look || "").trim(),
  };
  let trend = null, final = null;
  const plan = $("#reelPlan");
  plan.value = f.reelPlan;
  plan.addEventListener("input", () => {
    if (!d?.f) return;
    d.f.reelPlan = plan.value;
    try { localStorage.setItem("bm_draft", JSON.stringify(d)); } catch (_) {}
  });

  /* ---------- 1 · what's happening ---------- */
  const tick = (c, state) => { const li = $(`[data-c="${c}"]`); li.classList.remove("run", "done", "skip"); li.classList.add(state); };
  async function look() {
    show("look");
    $("#lookFor").textContent = `For ${brief.brand}`;
    $("#found").hidden = true; $("#checks").hidden = false;
    tick("brand", "run");
    let u = null;
    try { u = (await api("/api/understand", { method: "POST", body: JSON.stringify(brief) })).understood; tick("brand", "done"); }
    catch (e) { tick("brand", "skip"); }
    final = { ...brief, understood: u || undefined, clarify: "", offer: (u && u.offer) || brief.offer };
    tick("social", "run"); tick("domain", "run");
    let fd = null;
    try { fd = await api("/api/findings", { method: "POST", body: JSON.stringify(final) }); } catch (_) {}
    tick("social", fd && fd.viral && (fd.viral.rows || []).length ? "done" : "skip");
    tick("domain", fd ? "done" : "skip");
    draw(fd || {});
    $("#checks").hidden = true; $("#found").hidden = false;
    $("#goBtn").focus({ preventScroll: true });
  }

  let showAll = false;
  function draw(fd) {
    const rows = (fd.viral && fd.viral.rows) || [], linked = rows.filter((r) => r.link);
    const SEE = { x: "See it on X", youtube: "Watch", meme: "See the meme", song: "Listen", reel: "Read more", search: "See the search" };
    const list = () => {
      const pool = linked.length && !showAll ? linked : rows, shown = showAll ? pool : pool.slice(0, 6);
      $("#trNote").textContent = rows.length ? (linked.length ? `${linked.length} of ${rows.length} fit ${brief.brand}` : `${rows.length} trends`) : "";
      $("#trends").innerHTML = shown.length ? shown.map((r) => `<li class="${trend && trend.term === r.term ? "on" : ""}">
          ${r.picture ? `<img src="${esc(safe(r.picture))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="tr-ic">${r.kind === "x" ? "𝕏" : "#"}</span>`}
          <div class="tr-t"><b>${esc(r.term)}</b>${r.status === "rising" || r.status === "new" ? ` <span class="tag">${esc(r.status)}</span>` : ""}
            ${r.about ? `<p>${esc(r.about)}</p>` : ""}
            ${r.link ? `<p class="fit"><span>How it fits you:</span> ${esc(r.link)}</p>` : ""}
            ${r.url ? `<a href="${esc(safe(r.url))}" target="_blank" rel="noopener">${SEE[r.kind] || "Open"} ↗</a>` : ""}</div>
          ${r.link ? `<button type="button" class="use" data-term="${esc(r.term)}" aria-pressed="${trend && trend.term === r.term}">${trend && trend.term === r.term ? "Using ✓" : "Use this"}</button>` : ""}
        </li>`).join("")
        : `<li class="none">We couldn't read social media just now. Your ads will be made from your answers.</li>`;
      const extra = (linked.length ? rows.length : rows.length) - shown.length;
      $("#trMore").hidden = showAll || extra <= 0;
      $("#trMore").textContent = linked.length ? `See all ${rows.length} trends` : `Show ${extra} more`;
    };
    list();
    $("#trMore").onclick = () => { showAll = true; list(); };
    $("#trends").onclick = (e) => {
      const b = e.target.closest("[data-term]"); if (!b) return;
      const r = rows.find((x) => x.term === b.dataset.term);
      trend = trend && trend.term === r.term ? null : { term: r.term, searches: r.traffic, kind: r.kind, url: r.url, what_it_is: r.about || "", angle: r.link, why: r.link, fit: (r.score || 6) * 10 };
      list();
    };
    const li = (n) => `<li>${esc(n.title)}${n.source ? ` <small>${esc(n.source)}</small>` : ""}</li>`;
    const cat = fd.category_news || [], comp = fd.competitors || [];
    $("#industry").innerHTML = (cat.length ? `<ul class="news">${cat.slice(0, 5).map(li).join("")}</ul>` : `<p class="none">Nothing new in your industry this week.</p>`)
      + (comp.length ? `<p class="lbl">Others in your space</p><div class="chips">${comp.slice(0, 6).map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : "")
      + (fd.opportunity ? `<p class="gap"><b>Your chance to stand out:</b> ${esc(fd.opportunity)}</p>` : "");
    const mo = fd.moments || [], bn = fd.brand_news || [];
    $("#coming").innerHTML = (mo.length ? `<ul class="moments">${mo.slice(0, 5).map((m) => `<li><b>${esc(m.name)}</b><span>in ${esc(m.days_away)} days</span></li>`).join("")}</ul>` : `<p class="none">No big dates in the next few weeks.</p>`)
      + (bn.length ? `<p class="lbl">News about ${esc(brief.brand)}</p><ul class="news">${bn.slice(0, 3).map(li).join("")}</ul>` : "");
  }

  /* ---------- 2 · making it ---------- */
  let job = null, runId = "";
  const STEP = { idea: 0, posts: 1, reel: 2, pack: 3 };
  function progress(text, p, stage) {
    if (text) $("#now").textContent = text;
    if (p != null) $("#bar").style.width = `${Math.round(p * 100)}%`;
    if (stage) $$("#stages li").forEach((li) => { const k = STEP[li.dataset.s]; li.classList.toggle("done", k < STEP[stage]); li.classList.toggle("run", k === STEP[stage]); });
  }
  const keep = (v) => { try { v ? sessionStorage.setItem("bm_make", JSON.stringify(v)) : sessionStorage.removeItem("bm_make"); } catch (_) {} };

  async function make() {
    show("making");
    $("#makeFor").textContent = `For ${brief.brand || (job0 && job0.brand) || ""}`;
    progress("Starting…", 0.04, "idea");
    try {
      const { job_id } = await api("/api/jobs", { method: "POST", body: JSON.stringify({ ...final, trend, direction_reel: plan.value }) });
      job = job_id; keep({ id: job, brand: brief.brand });
      listen(job);
    } catch (e) { fail("We couldn't start making your ads. Your answers are safe, please try again."); }
  }

  const H = {
    run: (x) => { runId = x.run_id; keep({ id: job, brand: brief.brand, run: runId }); },
    stage: (x) => { if (x.stage === "think") progress("Reading your brand…", 0.1, "idea"); if (x.stage === "make") progress("Making your posts and video…", 0.55, "posts"); },
    thinking: (x) => progress(x.queue > 0 ? `Waiting in line, starting in ${x.queue} seconds…` : "Finding the big idea…", 0.25, "idea"),
    web: () => progress("Reading your website…", 0.14, "idea"),
    research: () => progress("Looking at your industry…", 0.2, "idea"),
    routes: () => progress("Trying three different ideas…", 0.3, "idea"),
    chosen: (x) => progress(`Going with “${x.route.name}”…`, 0.36, "idea"),
    draft: (x) => { $("#line").hidden = false; $("#line").textContent = `“${x.line}”`; progress("Polishing every line…", 0.42, "idea"); },
    writers: () => progress("Writing your posts…", 0.46, "posts"),
    editing: (x) => progress(x.queue > 0 ? `Waiting in line, starting in ${x.queue} seconds…` : "Checking every word…", 0.48, "posts"),
    art: () => progress("Designing your posts…", 0.52, "posts"),
    kit: (k) => { $("#line").hidden = false; $("#line").textContent = `“${k.idea.line}”`; progress("Designing your posts…", 0.58, "posts"); },
    kit_wait: (x) => progress(`Waiting for the photo studio, about ${x.seconds} seconds…`, 0.6, "posts"),
    kit_stage: (x) => { const t = { footage: ["Matching footage and timing the cuts", 0.68, "reel"], photo: ["Taking the photo…", 0.62, "posts"], posts: ["Designing your posts…", 0.72, "posts"], reel: ["Cutting your video…", 0.85, "reel"], package: ["Getting everything ready…", 0.95, "pack"] }[x.stage]; if (t) progress(...t); },
    reel: () => progress("Your video is done. Getting everything ready…", 0.92, "pack"),
    package: () => progress("Almost there…", 0.98, "pack"),
    error: (x) => fail(x.msg || "Something went wrong."),
    cancelled: () => { keep(null); show("look"); $("#found").hidden = false; $("#checks").hidden = true; },
    done: () => ready(),
  };
  function listen(id) {
    let seen = -1;
    const es = new EventSource(`/api/jobs/${id}/events`);
    Object.keys(H).forEach((t) => es.addEventListener(t, (e) => {
      const n = +e.lastEventId; if (n <= seen) return; seen = n;
      try { H[t](JSON.parse(e.data)); } catch (err) { console.warn(t, err); }
    }));
    es.addEventListener("end", () => es.close());
  }
  function ready() {
    keep(null);
    try { localStorage.removeItem("bm_draft"); } catch (_) {}
    progress("Done.", 1, "pack"); $$("#stages li").forEach((li) => { li.classList.remove("run"); li.classList.add("done"); });
    if (!runId) return fail("Your ads were made, but we couldn't find them. Open Brand HQ to see them.");
    $("#editBtn").href = `edit.html?run=${encodeURIComponent(runId)}&set=posts`;
    show("ready");
    $("#editBtn").focus();
  }
  function fail(msg) { keep(null); $("#oopsMsg").textContent = msg; show("oops"); }

  $("#goBtn").addEventListener("click", () => { if (final) make(); });
  $("#retryBtn").addEventListener("click", () => (final ? make() : look()));
  const mkAsk = $("#mkAsk"), mkKeep = $("#mkAskKeep"), mkStopConfirm = $("#mkAskStop");
  const closeAsk = () => { if (mkAsk) mkAsk.hidden = true; $("#stopBtn")?.focus(); };
  $("#stopBtn").addEventListener("click", () => {
    if (!job || !mkAsk) return;
    mkAsk.hidden = false;
    mkKeep.focus();
  });
  mkKeep?.addEventListener("click", closeAsk);
  mkAsk?.addEventListener("click", (e) => { if (e.target === mkAsk) closeAsk(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && mkAsk && !mkAsk.hidden) closeAsk(); });
  mkStopConfirm?.addEventListener("click", async () => {
    mkStopConfirm.disabled = true;
    try { await api(`/api/jobs/${job}/cancel`, { method: "POST" }); } catch (_) {}
    mkStopConfirm.disabled = false;
    closeAsk();
    H.cancelled();
    if (!final) look();
  });

  // a refresh while the ads were being made picks up where it was
  (async () => {
    if (job0 && job0.id) {
      try {
        const j = await api(`/api/jobs/${job0.id}`);
        if (!j.done) { job = job0.id; runId = job0.run || ""; show("making"); $("#makeFor").textContent = `For ${job0.brand || ""}`; progress("Still making your ads…", 0.5); listen(job); return; }
      } catch (_) {}
      keep(null);
      if (!d || !d.f) { location.replace("index.html"); return; }
    }
    look();
  })();
})();
