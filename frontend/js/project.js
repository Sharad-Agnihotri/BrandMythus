/* Start a project: brief -> "making it" -> the campaign revealed one chapter at a time. */
(function () {
  const { api, esc } = NK;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const CHAPS = [["idea", "Big idea"], ["ad", "The ad"], ["posts", "Posts"], ["brand", "Why it works"], ["take", "Download"]];
  let S = null, cur = -1, timer = null;

  /* ------------------------------------------------------------------ brief */
  $$(".pills").forEach((g) => g.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (g.classList.contains("single")) { $$("button", g).forEach((x) => x.classList.toggle("on", x === b)); return; }
    b.classList.toggle("on");
    if (!$$(".on", g).length) b.classList.add("on");
  }));
  async function team() {
    const SAY = { ready: ["", "Team ready · takes a few minutes"], limited: ["var(--kumkum)", "Very busy today · expect simpler writing"],
      busy: ["#E9A089", "Our writers are away right now · drafts will be basic"], off: ["#E9A089", "Our writers are away right now · drafts will be basic"] };
    let h = { team: "down" };
    try { h = await api("/api/health", { timeout: 5000 }); } catch (_) {}
    const [c, t] = SAY[h.team] || ["#E9A089", "We can't reach the studio · check your connection"];
    $("#engine").innerHTML = `<i${c ? ` style="background:${c}"` : ""}></i>${t}`; S0.pro = h.pro;
  }
  team();
  const S0 = { logo_id: "", product_id: "", product_ids: [], productUrls: [], logoUrl: "" };
  async function uploadProducts(files, drop) {
    files = [...files].filter((f) => f.type.startsWith("image/")).slice(0, 4);
    if (!files.length) return;
    drop.classList.add("has");
    drop.querySelector(".thumbs")?.remove();
    drop.insertAdjacentHTML("beforeend", `<div class="thumbs">${files.map((f) => `<img src="${URL.createObjectURL(f)}" alt="">`).join("")}</div>`);
    S0.product_ids = []; S0.productUrls = [];
    for (const f of files) {
      const fd = new FormData(); fd.append("file", f);
      try {
        const r = await fetch("/api/upload/product", { method: "POST", body: fd });
        if (!r.ok) throw new Error();
        const j = await r.json(); S0.product_ids.push(j.id); S0.productUrls.push(j.url);
      } catch (e) { BM.toast(`${f.name} could not be uploaded.`); }
    }
    S0.product_id = S0.product_ids[0] || "";
    if (!drop.querySelector(".x")) drop.insertAdjacentHTML("beforeend", '<span class="x" data-clear="1">✕</span>');
    previews();
  }
  async function uploadFile(file, kind, drop) {
    if (!file || !file.type.startsWith("image/")) return;
    drop.classList.add("has");
    drop.querySelector("img")?.remove();
    const img = new Image(); img.src = URL.createObjectURL(file); drop.appendChild(img);
    const fd = new FormData(); fd.append("file", file);
    try {
      const r = await fetch(`/api/upload/${kind}`, { method: "POST", body: fd });
      if (!r.ok) throw new Error(await r.text());
      const j = await r.json(); S0[`${kind}_id`] = j.id; if (kind === "logo") S0.logoUrl = j.url;
      previews();
      if (!drop.querySelector(".x")) drop.insertAdjacentHTML("beforeend", '<span class="x" data-clear="1">✕</span>');
    } catch (e) { drop.classList.remove("has"); img.remove(); BM.toast("That image could not be uploaded. Try a PNG or JPG."); }
  }
  $$(".drop").forEach((drop) => {
    const input = drop.querySelector("input"), kind = input.dataset.kind;
    input.addEventListener("change", () => (kind === "product" ? uploadProducts(input.files, drop) : uploadFile(input.files[0], kind, drop)));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); kind === "product" ? uploadProducts(e.dataTransfer.files, drop) : uploadFile(e.dataTransfer.files[0], kind, drop); });
    drop.addEventListener("click", (e) => {
      if (e.target.closest("[data-clear]")) {
        e.preventDefault(); S0[`${kind}_id`] = ""; if (kind === "product") { S0.product_ids = []; S0.productUrls = []; } else S0.logoUrl = "";
        drop.classList.remove("has"); drop.querySelector("img")?.remove(); drop.querySelector(".thumbs")?.remove(); e.target.remove(); input.value = ""; previews();
      }
    });
  });
  gsap.from([".brief-intro > *", ".form-card"], { y: 30, autoAlpha: 0, duration: 1, ease: "expo.out", stagger: 0.07 });

  /* the form in three steps: facts -> look -> content */
  let step = 0;
  const HASH = ["", "#look", "#content", "#check", "#found"];
  function remember(n) { if ((history.state || {}).step !== n) history.pushState({ step: n }, "", location.pathname + location.search + HASH[n]); }
  addEventListener("popstate", (e) => {
    if ($("#making").classList.contains("on")) { history.pushState({ step: 4 }, "", location.pathname + location.search + "#found"); BM.toast("Still making it. You can stop it below, or open Brand HQ and come back."); return; }
    if ($("#reveal").classList.contains("on")) { closeReveal(); BM.toast("Your campaign is saved in Brand HQ.", 4000, { label: "Open it", run: () => { location.href = $("#openHq").href; } }); }
    const n = (e.state || {}).step || 0;
    if (!$(`[data-go='${n}']`).disabled) showStepRaw(n);
  });
  function showStep(n) {
    if (n > 0 && !checkFacts()) return;
    remember(n);
    step = n;
    $$(".step").forEach((f) => f.classList.toggle("on", +f.dataset.step === n));
    $$("#stepsH button").forEach((b) => { b.classList.toggle("on", +b.dataset.go === n); b.classList.toggle("done", +b.dataset.go < n); });
    if (n === 1) previews();
    $("#brief").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function checkFacts() {
    let ok = true;
    const need = { "#brand": [1, "Add your brand's name"], "#product": [2, "Say what you sell, in a few words"], "#truth": [3, "Give one real reason people pick you"] };
    Object.entries(need).forEach(([id, [min, msg]]) => { const bad = $(id).value.trim().length < min; mark(id, bad ? msg : ""); ok = ok && !bad; });
    if (!ok) { remember(0); showStepRaw(0); $(".q.bad input").focus({ preventScroll: true }); $(".q.bad").scrollIntoView({ behavior: "smooth", block: "center" }); }
    return ok;
  }
  function mark(id, msg) {
    const q = $(id).closest(".q"), old = q.querySelector(".qerr");
    q.classList.toggle("bad", !!msg); $(id).setAttribute("aria-invalid", !!msg);
    if (old) old.remove();
    if (msg) { q.insertAdjacentHTML("beforeend", `<p class="qerr" id="${id.slice(1)}Err" role="alert">${msg}</p>`); $(id).setAttribute("aria-describedby", `${id.slice(1)}Err`); }
  }
  ["#brand", "#product", "#truth"].forEach((id) => $(id).addEventListener("input", () => { if ($(id).closest(".q").classList.contains("bad") && $(id).value.trim().length > 1) mark(id, ""); }));
  function showStepRaw(n) { step = n; $$(".step").forEach((f) => f.classList.toggle("on", +f.dataset.step === n)); $$("#stepsH button").forEach((b) => b.classList.toggle("on", +b.dataset.go === n)); }
  $$("[data-next]").forEach((b) => b.addEventListener("click", () => showStep(step + 1)));
  $$("[data-back]").forEach((b) => b.addEventListener("click", () => showStep(step - 1)));
  $$("#stepsH button").forEach((b) => b.addEventListener("click", () => showStep(+b.dataset.go)));

  // post styles, previewed live with the client's own name, line, colour, logo and product
  const STYLE_KEYS = window.NKR ? Object.keys(NKR.THEMES) : [];
  const picked = new Set(["bold", "editorial"]);
  if (window.NKR) {
    $("#styles").innerHTML = STYLE_KEYS.map((k) => `<button type="button" class="sty ${picked.has(k) ? "on" : ""}" data-k="${k}" title="${esc(NKR.THEMES[k].note)}"><canvas width="270" height="338"></canvas><span>${NKR.THEMES[k].name}</span></button>`).join("");
    $("#styles").addEventListener("click", (e) => {
      const b = e.target.closest(".sty"); if (!b) return;
      const k = b.dataset.k;
      if (picked.has(k)) { if (picked.size > 1) picked.delete(k); } else { if (picked.size >= 3) picked.delete([...picked][0]); picked.add(k); }
      $$("#styles .sty").forEach((x) => x.classList.toggle("on", picked.has(x.dataset.k)));
    });
    Object.keys(NKR.FONTS).forEach(NKR.loadFonts);
  }
  const classic = () => ($("#designer .on") || {}).dataset?.v === "classic";
  $("#designer").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; $$("#designer button").forEach((x) => x.classList.toggle("on", x === b)); $("#classicBox").hidden = !classic(); previews(); });
  let pvH = 0;
  function previews() {
    if (!classic()) return;
    if (!window.NKR) return;
    clearTimeout(pvH);
    pvH = setTimeout(async () => {
      const name = $("#brand").value.trim() || "Your brand";
      const col = $("#colorAuto").checked ? "#E0A458" : $("#color").value;
      const dark = "#15120E", light = "#F6F0E6";
      const lib = S0.productUrls.map((u, i) => ({ id: "pv" + i, url: u, kind: "product" }));
      await Promise.all([NKR.image(S0.logoUrl), ...lib.map((a) => NKR.image(a.url))]);
      const doc = { look: { theme: "bold", fonts: "auto", palette: [col, dark, light], aspect: "4:5" },
        brand: { name, handle: "@" + name.toLowerCase().replace(/[^a-z0-9]/g, ""), logo: S0.logoUrl || null },
        library: lib, reel: { end: { cta: "Shop now" } } };
      const title = ($("#truth").value.trim() || "Your best line goes *here*").replace(/^(\S+\s+\S+)/, "*$1*");
      const slide = { kind: "product", kicker: $("#product").value.trim().slice(0, 28) || "New", title, body: $("#price").value.trim() ? `From ${$("#price").value.trim()}` : "",
        img: lib[0] ? "pv0" : null, focus: { x: 0.5, y: 0.45, zoom: 1 }, logo: true, single: true };
      $$("#styles canvas").forEach((cv) => NKR.slide(cv.getContext("2d"), 270, 338, doc, { ...slide, theme: cv.parentElement.dataset.k }, 0, 1));
    }, 120);
  }
  ["#brand", "#truth", "#product", "#price", "#color"].forEach((id) => $(id).addEventListener("input", previews));
  $("#colorAuto").addEventListener("change", previews);
  $("#color").addEventListener("input", () => { $("#colorAuto").checked = false; });

  // content types: up to 4
  $("#types").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const on = $$("#types .on");
    if (b.classList.contains("on")) { if (on.length > 1) b.classList.remove("on"); }
    else { if (on.length >= 4) on[0].classList.remove("on"); b.classList.add("on"); }
  });

  /* step 4: we read the whole brief and play it back; the client corrects it; only then do we make anything */
  const TYPE_NAME = { product: "Product showcase", meme: "Meme / relatable", tips: "Tip / how-to", story: "Customer story", offer: "Offer / launch", bts: "Behind the scenes", festive: "Festive / moment" };
  let draftBrief = null;
  $("#brief").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!checkFacts()) return;
    draftBrief = collect();
    const btn = $("#goBtn"); btn.classList.add("busy"); const label = btn.firstChild.textContent; btn.firstChild.textContent = "Reading your brief and website… ";
    try {
      const { understood: u } = await api("/api/understand", { method: "POST", body: JSON.stringify(draftBrief) });
      $("#uProduct").value = u.product || ""; $("#uBuyer").value = u.buyer || ""; $("#uWhy").value = u.why_buy || "";
      $("#uFacts").value = (u.facts || []).join("\n"); $("#uOffer").value = u.offer || ""; $("#uTone").value = u.tone || "";
      $("#uAvoid").value = (u.avoid || []).join("\n");
      $("#uPlan").innerHTML = (u.post_plan || []).map((x) => `<div class="pl" data-type="${esc(x.type)}"><span>${esc(TYPE_NAME[x.type] || x.type)}</span><textarea rows="2">${esc(x.angle)}</textarea></div>`).join("");
      $("#pbFallback").hidden = !u.fallback;
      team();
      $("#pbAsk").hidden = !(u.unclear || []).length;
      $("#pbAsk").innerHTML = (u.unclear || []).length ? `<b>A quick question before we start</b>${u.unclear.map((q, i) => `<label>${esc(q)}<input data-q="${i}" maxlength="200" placeholder="Your answer (optional)"></label>`).join("")}` : "";
      draftBrief.understood = u;
      S0.foundP = api("/api/findings", { method: "POST", body: JSON.stringify(draftBrief) }).catch(() => null);
      $("[data-go='3']").disabled = false;
      remember(3); showStepRaw(3); $$("#stepsH button").forEach((b) => b.classList.toggle("done", +b.dataset.go < 3));
      $("#brief").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) { BM.toast("We couldn't read your brief just now. Your answers are safe - please try again.", 5000); console.warn(err); }
    btn.classList.remove("busy"); btn.firstChild.textContent = label;
  });
  $("#makeBtn").addEventListener("click", () => {
    if (!draftBrief) return;
    const lines = (id) => $(id).value.split("\n").map((x) => x.trim()).filter(Boolean);
    const u = {
      ...draftBrief.understood, product: $("#uProduct").value.trim(), buyer: $("#uBuyer").value.trim(), why_buy: $("#uWhy").value.trim(),
      facts: lines("#uFacts"), offer: $("#uOffer").value.trim(), tone: $("#uTone").value.trim(), avoid: lines("#uAvoid"),
      post_plan: $$("#uPlan .pl").map((r) => ({ type: r.dataset.type, angle: r.querySelector("textarea").value.trim() })).filter((x) => x.angle),
    };
    const answers = $$("#pbAsk input").map((i) => (i.value.trim() ? `${draftBrief.understood.unclear[+i.dataset.q]} -> ${i.value.trim()}` : "")).filter(Boolean).join(" | ");
    draftBrief.final = { ...draftBrief, understood: u, clarify: answers, offer: u.offer };
    $("[data-go='4']").disabled = false;
    remember(4); showStepRaw(4); $$("#stepsH button").forEach((b) => b.classList.toggle("done", +b.dataset.go < 4));
    $("#brief").scrollIntoView({ behavior: "smooth", block: "start" });
    showFindings();
  });
  $("#goMake").addEventListener("click", () => {
    if (!draftBrief || !draftBrief.final) return;
    start({ ...draftBrief.final, trend: S0.trend || null });
  });
  // any change to the answers means the reading must be redone
  $$("[data-step='0'] input, [data-step='0'] textarea, [data-step='2'] input").forEach((el) => el.addEventListener("input", () => { $("[data-go='3']").disabled = true; $("[data-go='4']").disabled = true; }));

  // step 5: everything we found for this brand, before writing a word
  async function showFindings() {
    const box = $("#foundBox");
    box.innerHTML = '<p class="tload">Reading your website, the news and what people are sharing… (about 20 seconds)</p>';
    let f = S0.foundP ? await S0.foundP : null;
    if (!f) { try { f = await api("/api/findings", { method: "POST", body: JSON.stringify(draftBrief.final) }); } catch (_) { f = null; } }
    if (!f) { box.innerHTML = '<p class="tnote">We couldn\'t read the web just now - your campaign will still be made from your answers.</p>'; return; }
    const li = (n) => `<li>${esc(n.title)}${n.source ? ` <small>· ${esc(n.source)}</small>` : ""}</li>`;
    const w = f.website || {};
    const site = w.ok ? `<p>Read ${w.pages.length || 1} page${(w.pages.length || 1) > 1 ? "s" : ""} of <b>${esc((w.url || "").replace(/^https?:\/\//, ""))}</b>.</p>`
      : `<p class="none">No website given - add one to the brief and we'll read it.</p>`;
    const facts = [...(f.products || []).slice(0, 8), ...(f.proof || []).slice(0, 6)];
    box.innerHTML = `<div class="found">
      <div class="fnd"><h4>From your website ${w.blocked && w.blocked.length ? `<small>${w.blocked.length} page(s) we couldn't open</small>` : ""}</h4>${site}
        ${f.what_they_sell ? `<p style="margin-top:8px">${esc(f.what_they_sell)}</p>` : ""}
        ${facts.length ? `<div class="chips4">${facts.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}</div>
      <div class="fnd"><h4>What's viral right now <small id="allNote"></small></h4>
        <p class="vsub">What people are sharing right now, and which of it your brand can jump on. Pick one to ride (optional).</p><div id="allBox"></div></div>
      <div class="fnd"><h4>News about you <small>${(f.brand_news || []).length} stories</small></h4>
        ${(f.brand_news || []).length ? `<ul>${f.brand_news.map(li).join("")}</ul>` : `<p class="none">No recent news that's truly about your brand - that's normal for newer brands.</p>`}</div>
      <div class="fnd"><h4>Happening in your category <small>${(f.category_news || []).length} stories</small></h4>
        ${(f.category_news || []).length ? `<ul>${f.category_news.map(li).join("")}</ul>` : `<p class="none">Nothing new in your category this week.</p>`}</div>
      <div class="fnd"><h4>Your competitors & the gap you can own</h4>
        ${(f.competitors || []).length ? `<div class="chips4">${f.competitors.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}
        ${f.opportunity ? `<div class="gap"><b>The gap:</b> ${esc(f.opportunity)}</div>` : ""}
        ${(f.cliches || []).length ? `<p style="margin-top:10px;font-size:13px;color:var(--dim)">What everyone in your category says - we'll avoid it:</p><div class="chips4 avoid">${f.cliches.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}</div>
      <div class="fnd"><h4>Coming up <small>moments your posts can use</small></h4>
        ${(f.moments || []).length ? `<div class="moments">${f.moments.map((m) => `<div><b>in ${m.days_away} days</b>${esc(m.name)}</div>`).join("")}</div>` : `<p class="none">No big moments in the next few weeks.</p>`}</div>
    </div>`;
    try { S0.trend = JSON.parse(sessionStorage.getItem("nk_trend") || "null"); } catch (_) { S0.trend = null; }
    const pick = (t) => { S0.trend = t; try { sessionStorage.setItem("nk_trend", JSON.stringify(t)); } catch (_) {} };
    allTrends(f.viral, pick);
    team();
  }

  // the whole live board, grouped; trends that link to this brand come first, with how they link
  let allMode = "linked";
  const openG = new Set();
  function allTrends(all, pick) {
    const box = $("#allBox"), rows = (all && all.rows) || [];
    if (!rows.length) { box.innerHTML = '<p class="none">Couldn\'t read what\'s viral just now - your campaign will stand on its own.</p>'; return; }
    const linked = rows.filter((r) => r.link);
    $("#allNote").textContent = all.judged === false ? `${rows.length} things · fit not checked` : `${rows.length} things · ${linked.length} fit you`;
    if (!linked.length) allMode = "all";
    const cur = S0.trend && S0.trend.term;
    const SEE = { x: "See it on X", youtube: "Watch on YouTube", meme: "See the meme", song: "Listen", reel: "Read the story", search: "See the search" };
    const row = (r) => `<li class="${r.link ? "lk" : ""} k-${r.kind}">${r.picture ? `<img class="vth" src="${NK.safeUrl(r.picture)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="vth vx">${r.kind === "x" ? "𝕏" : "#"}</span>`}
      <div><b>${esc(r.term)}</b>${r.status === "rising" ? '<span class="tst">rising</span>' : r.status === "new" ? '<span class="tst">new</span>' : ""}${r.traffic ? `<span class="tv">${esc(r.traffic)}</span>` : ""}
        ${r.about ? `<p class="ab">${esc(r.about)}</p>` : ""}
        ${r.url ? `<a href="${NK.safeUrl(r.url)}" target="_blank" rel="noopener">${SEE[r.kind] || "Open"} ↗</a>` : ""}
        ${r.link ? `<p class="how"><i>Fits you</i>${esc(r.link)}</p>` : ""}</div>
      ${r.link ? `<button type="button" class="ride ${cur === r.term ? "on" : ""}" data-term="${esc(r.term)}">${cur === r.term ? "Riding ✓" : "Ride this"}</button>` : ""}</li>`;
    const groups = [...new Set(rows.map((r) => r.label))];
    const shown = allMode === "linked" ? linked : rows, TOP = 4;
    box.innerHTML = `<div class="allsw">${linked.length ? `<button type="button" data-m="linked" class="${allMode === "linked" ? "on" : ""}">Linked to ${esc(draftBrief.final.brand || "you")} (${linked.length})</button>` : ""}
        <button type="button" data-m="all" class="${allMode === "all" ? "on" : ""}">Everything (${rows.length})</button></div>
      ${allMode === "linked" ? `<ul class="alltr">${shown.map(row).join("")}</ul>`
        : groups.map((g) => `<p class="allg">${esc(g)}</p>${((gr) => `<ul class="alltr">${gr.slice(0, openG.has(g) ? 99 : TOP).map(row).join("")}</ul>${gr.length > TOP && !openG.has(g) ? `<button type="button" class="moreg" data-more="${esc(g)}">Show ${gr.length - TOP} more</button>` : ""}`)(rows.filter((r) => r.label === g).sort((a, b) => !!b.link - !!a.link))}`).join("")}
      ${all.judged === false ? '<p class="tskip">Our planner was busy, so we couldn\'t check which of these fit your brand this time.</p>' : ""}`;
    box.onclick = (e) => {
      const mg = e.target.closest("[data-more]"); if (mg) { openG.add(mg.dataset.more); allTrends(all, pick); return; }
      const m = e.target.closest("[data-m]"); if (m) { allMode = m.dataset.m; allTrends(all, pick); return; }
      const b = e.target.closest("[data-term]"); if (!b) return;
      const r = rows.find((x) => x.term === b.dataset.term);
      if (cur === r.term) { S0.trend = null; try { sessionStorage.removeItem("nk_trend"); } catch (_) {} }
      else pick({ term: r.term, searches: r.traffic, kind: r.kind, url: r.url, what_it_is: r.about || "", angle: r.link, why: r.link, fit: (r.score || 6) * 10 });
      allTrends(all, pick);
    };
  }

  // the trend radar: live trends this brand can ride, with the angle; the client may pick one
  async function loadTrends(b) {
    const box = $("#trendBox");
    if (!box || !window.NKT) return;
    let chosen = null;
    try { chosen = JSON.parse(sessionStorage.getItem("nk_trend") || "null"); } catch (_) {}
    S0.trend = chosen;
    box.innerHTML = '<p class="tload">Scanning what India is searching right now and reading the stories behind it…</p>';
    try {
      const res = await api("/api/trends/for", { method: "POST", body: JSON.stringify({ brand: b.brand, product: b.product, truth: b.truth, audience: b.audience, language: b.language }) });
      if (chosen && !(res.picks || []).some((t) => t.term === chosen.term)) res.picks = [chosen, ...(res.picks || [])];
      NKT.cards(box, res, { pickable: true, chosen, onPick: (t) => { S0.trend = t; try { sessionStorage.setItem("nk_trend", JSON.stringify(t)); } catch (_) {} } });
    } catch (e) { box.innerHTML = '<p class="tnote">Couldn\'t check trends right now - the campaign will stand on its own.</p>'; }
  }

  /* one place for brands: pick one and the whole brief fills in; any brief can be saved as a brand */
  const BRANDS = {};
  async function loadBrands() {
    if (new URLSearchParams(location.search).get("new")) {  // a fresh brief was asked for: once, not on every refresh
      if (!sessionStorage.getItem("bm_job")) clearDraft();
      history.replaceState(history.state, "", location.pathname + location.hash);
    }
    let list = [];
    try { list = await api("/api/brands", { timeout: 6000 }); } catch (_) {}
    $("#kitPick").insertAdjacentHTML("beforeend", list.map((k) => `<option value="${esc(k.id)}">${esc(k.brand)}</option>`).join(""));
    list.forEach((k) => { BRANDS[k.id] = k; });
    $("#kitBar").hidden = !list.length;
    const q = new URLSearchParams(location.search), want = q.get("brand"), draft = readDraft();
    if (draft && !q.get("new") && (!want || (BRANDS[want] && draft.f.brand.trim().toLowerCase() === BRANDS[want].brand.toLowerCase()))) {
      restore(draft);
      if (q.get("next")) {  // the brand questions were answered on the home page: carry on with the next step
        history.replaceState(history.state, "", location.pathname + location.hash);
        const n = +q.get("next") || 1;
        if (n >= 3) { showStep(2); $("#brief").requestSubmit(); }  // everything was answered: go straight to "what we understood"
        else showStep(Math.max(1, n));
      }
      return;
    }
    if (want && BRANDS[want]) { $("#kitPick").value = want; await useBrand(want); }
  }
  async function useBrand(id) {
    try { applyKit(await api(`/api/brands/${encodeURIComponent(id)}/brief`)); BM.setBrand(BRANDS[id], true); saveDraft(); }
    catch (_) { BM.toast("We couldn't open that brand. Please try again."); }
  }

  /* the brief saves itself: a refresh, a closed tab or the Back button never loses it */
  const FIELDS = ["brand", "product", "truth", "audience", "price", "proof", "offer", "website", "language", "inspiration", "look", "always", "never", "color", "humour", "premium", "reelPlan"];
  let draftH = null, restoring = false;
  function saveDraft() {
    if (restoring) return;
    clearTimeout(draftH);
    draftH = setTimeout(() => {
      const f = {}; FIELDS.forEach((k) => { f[k] = $("#" + k).value; });
      if (!f.brand.trim() && !f.product.trim() && !f.truth.trim()) return;
      const on = (sel) => $$(`${sel} .on`).map((b) => b.dataset.v);
      try { localStorage.setItem("bm_draft", JSON.stringify({ t: Date.now(), f, auto: $("#colorAuto").checked, tone: on("#tone"), types: on("#types"), photo: on("#photoMode"), styles: [...picked], classic: classic(),
        s0: { logo_id: S0.logo_id, logoUrl: S0.logoUrl, product_ids: S0.product_ids, productUrls: S0.productUrls }, pick: $("#kitPick").value })); } catch (_) {}
    }, 250);
  }
  function readDraft() {
    try { const d = JSON.parse(localStorage.getItem("bm_draft") || "null"); return d && Date.now() - d.t < 14 * 864e5 ? d : null; } catch (_) { return null; }
  }
  function clearDraft() { clearTimeout(draftH); try { localStorage.removeItem("bm_draft"); } catch (_) {} }
  function restore(d) {
    restoring = true;
    applyKit({ ...d.f, color: d.auto ? "" : d.f.color, tone: d.tone, content_types: d.types, photo_mode: d.photo[0], styles: d.styles, classic: !!d.classic, logo_id: d.s0.logo_id, logo_url: d.s0.logoUrl, product_ids: d.s0.product_ids, product_urls: d.s0.productUrls });
    if (d.pick && BRANDS[d.pick]) $("#kitPick").value = d.pick;
    restoring = false;
    $("#keptBar span").textContent = `We kept your answers${d.f.brand.trim() ? ` for ${d.f.brand.trim()}` : ""}.`;
    $("#keptBar").hidden = false;
    scrollTo(0, 0);
  }
  $("#freshBtn").addEventListener("click", async () => {
    if (!(await BM.ask("Start a new brief?", "This clears the answers on this page. Saved brands and campaigns stay in Brand HQ.", "Clear and start", { no: "Keep my answers" }))) return;
    clearDraft(); location.href = "studio.html?new=1";
  });
  $("#brief").addEventListener("input", saveDraft);
  $("#brief").addEventListener("click", () => setTimeout(saveDraft, 0));

  function applyKit(k) {
    $("#reelPlan").value = k.reelPlan || k.direction_reel;
    ["brand", "product", "truth", "audience", "price", "proof", "website", "always", "never", "inspiration", "look", "offer"].forEach((f) => { if ($(`#${f}`)) $(`#${f}`).value = k[f] || ""; });
    ["humour", "premium"].forEach((f) => { if (k[f] != null && k[f] !== "") $(`#${f}`).value = k[f]; });
    if (k.language) $("#language").value = k.language;
    if (k.classic !== undefined) { $$("#designer button").forEach((x) => x.classList.toggle("on", x.dataset.v === (k.classic ? "classic" : "director"))); $("#classicBox").hidden = !k.classic; }
    if ((k.styles || []).length) { picked.clear(); k.styles.forEach((x) => picked.add(x)); $$("#styles .sty").forEach((x) => x.classList.toggle("on", picked.has(x.dataset.k))); }
    $("#colorAuto").checked = !k.color; if (k.color) $("#color").value = k.color;
    const on = (sel, vals) => { if (vals && vals.length) $$(`${sel} button`).forEach((b) => b.classList.toggle("on", vals.includes(b.dataset.v))); };
    on("#tone", k.tone); on("#types", k.content_types);
    if (k.photo_mode) on("#photoMode", [k.photo_mode]);
    S0.logo_id = k.logo_id || ""; S0.logoUrl = k.logo_url || "";
    S0.product_ids = k.product_ids || []; S0.productUrls = k.product_urls || []; S0.product_id = S0.product_ids[0] || "";
    const show = (drop, urls) => {
      drop.querySelector("img")?.remove(); drop.querySelector(".thumbs")?.remove();
      drop.classList.toggle("has", !!urls.length);
      if (urls.length) drop.insertAdjacentHTML("beforeend", `<div class="thumbs">${urls.map((u) => `<img src="${esc(u)}" alt="">`).join("")}</div>${drop.querySelector(".x") ? "" : '<span class="x" data-clear="1">✕</span>'}`);
    };
    show($("#dropLogo"), S0.logoUrl ? [S0.logoUrl] : []); show($("#dropProduct"), S0.productUrls);
    previews();
  }
  $("#kitPick").addEventListener("change", (e) => { if (BRANDS[e.target.value]) useBrand(e.target.value); else location.href = "studio.html?new=1"; });
  $("#saveKit").addEventListener("click", async (e) => {
    if (!checkFacts()) return;
    e.target.disabled = true;
    try {
      const k = await api("/api/brands/save", { method: "POST", body: JSON.stringify(collect()) });
      if (!BRANDS[k.id]) $("#kitPick").insertAdjacentHTML("beforeend", `<option value="${esc(k.id)}">${esc(k.brand)}</option>`);
      BRANDS[k.id] = k; $("#kitPick").value = k.id; $("#kitBar").hidden = false; BM.setBrand(k, true);
      e.target.textContent = "Saved in Brand HQ ✓";
    } catch (err) { BM.toast("Couldn't save the brand. Please try again."); }
    e.target.disabled = false;
  });
  BM.onBrand((b) => { if (b && BRANDS[b.id]) { $("#kitPick").value = b.id; useBrand(b.id); } });
  loadBrands();

  function collect() {
    return {
      brand: $("#brand").value.trim(), product: $("#product").value.trim(), truth: $("#truth").value.trim(),
      audience: $("#audience").value.trim() || "people who would love this product", tone: $$("#tone .on").map((b) => b.dataset.v),
      language: $("#language").value, market: "IN", direction: "",
      website: $("#website").value.trim(), logo_id: S0.logo_id, product_id: S0.product_id, product_ids: S0.product_ids,
      price: $("#price").value.trim(), proof: $("#proof").value.trim(), offer: $("#offer").value.trim(),
      content_types: $$("#types .on").map((b) => b.dataset.v), styles: classic() ? [...picked] : [], classic: classic(),
      direction_reel: $("#reelPlan").value,
      photo_mode: ($("#photoMode .on") || {}).dataset?.v || "product", color: $("#colorAuto").checked ? "" : $("#color").value,
      humour: +$("#humour").value, premium: +$("#premium").value,
      always: $("#always").value.trim(), never: $("#never").value.trim(), inspiration: $("#inspiration").value.trim(),
      look: $("#look").value.trim(),
    };
  }

  /* ------------------------------------------------------------------ making it */
  function making(title, sub, progress) {
    const h = $("#mkTitle");
    if (title && h.dataset.t !== title) {
      h.dataset.t = title;
      gsap.to(h, { autoAlpha: 0, y: -20, duration: 0.25, onComplete: () => { h.innerHTML = title; gsap.fromTo(h, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: "expo.out" }); } });
    }
    if (sub !== undefined) $("#mkSub").textContent = sub;
    if (progress !== undefined) gsap.to("#mkBar", { scaleX: progress, duration: 0.8, ease: "power2.out" });
  }
  function countdown(sec, title, sub) {
    clearInterval(timer);
    let left = sec;
    const tick = () => { making(title, left > 0 ? `${sub} (starting in ${left}s)` : sub); if (left-- <= 0) clearInterval(timer); };
    tick();
    timer = setInterval(tick, 1000);
  }

  /* ------------------------------------------------------------------ reveal chapters */
  $("#chapDots").innerHTML = CHAPS.map(([k, l], i) => `<button data-i="${i}" aria-label="${l}" title="${l}"><i></i><span>${l}</span></button>`).join("");
  function go(i) {
    i = Math.max(0, Math.min(CHAPS.length - 1, i));
    if (i === cur) return;
    const chaps = $$(".chap"), dir = i > cur ? 1 : -1;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // A new selection owns the transition, including rapid reversals.
    gsap.killTweensOf(chaps);
    chaps.forEach((chapter, j) => {
      chapter.inert = j !== i;
      if (j !== i && j !== cur) gsap.set(chapter, { autoAlpha: 0 });
    });
    if (cur >= 0) gsap.to(chaps[cur], { autoAlpha: 0, x: -40 * dir, duration: reduce ? 0 : .18 });
    chaps[i].scrollTop = 0;
    gsap.fromTo(chaps[i], { autoAlpha: 0, x: reduce ? 0 : 40 * dir },
      { autoAlpha: 1, x: 0, duration: reduce ? 0 : .38, ease: "power3.out" });
    cur = i;
    $$("#chapDots button").forEach((button, j) => {
      button.classList.toggle("on", j === i);
      if (j === i) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    $("#prevBtn").disabled = i === 0;
    $("#nextBtn").innerHTML = i === CHAPS.length - 1 ? "Open Edit Room <span>→</span>" : `Next: ${CHAPS[i + 1][1]} <span>→</span>`;
    const v = $("#rPhone video");
    if (v) { if (i === 1) v.play().catch(() => {}); else v.pause(); }
  }
  $("#nextBtn").addEventListener("click", () => {
    if (cur < CHAPS.length - 1) return go(cur + 1);
    const ed = $("#openEdit");
    if (ed && ed.getAttribute("aria-disabled") !== "true" && ed.href) location.href = ed.href;
    else { BM.toast("Still finishing your kit — buttons light up in a moment."); $(".final-acts")?.scrollIntoView({ behavior: "smooth", block: "center" }); }
  });
  $("#prevBtn").addEventListener("click", () => go(cur - 1));
  $("#chapDots").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) go(+b.dataset.i); });
  addEventListener("keydown", (e) => {
    if (!$("#reveal").classList.contains("on") || $("#cd").classList.contains("on")) return;
    if (e.target.closest("input,textarea,select,video,[contenteditable]")) return;
    if (e.key === "ArrowRight") go(cur + 1);
    if (e.key === "ArrowLeft") go(cur - 1);
  });

  function openReveal() {
    if ($("#reveal").classList.contains("on")) return;
    clearInterval(timer);
    gsap.to("#making", { autoAlpha: 0, duration: 0.6, onComplete: () => ($("#making").classList.remove("on"), gsap.set("#making", { clearProps: "all" })) });
    $("#reveal").classList.add("on");
    $("#chapNav").classList.add("on");
    $("#cdOpen").classList.add("on");
    cur = -1;
    $$(".chap").forEach((c) => gsap.set(c, { autoAlpha: 0 }));
    go(0);
  }

  function fillKit(k) {
    S.kit = k;
    $("#rIdea").textContent = k.idea.name;
    $("#rLine").textContent = `“${k.idea.line}”`;
    $("#rSum").textContent = k.idea.summary;
    $("#rWhy").textContent = k.idea.why ? `Why: ${k.idea.why}` : "";
    $("#alts").innerHTML = (k.alternatives || []).map((a, i) => `<div class="alt"><b>${esc(a.name)}</b>${a.line ? `<i>“${esc(a.line)}”</i>` : ""}<p>${esc(a.summary || "")}</p>
      <button data-alt="${i}">Make this one instead →</button></div>`).join("");
    $("#altsBtn").style.display = (k.alternatives || []).length ? "" : "none";
    $("#rInsight").textContent = `“${k.brand.insight}”`;
    $("#rVoice").innerHTML = k.brand.voice ? `Brand voice: <b>${esc(k.brand.voice)}</b>` : "";
    $("#rSw").innerHTML = k.brand.colors.map((c, i) => `<div style="background:${c};color:${i === 1 ? "#f6f0e6" : i === 2 ? "#14110e" : lum(c) > 0.45 ? "#14110e" : "#f6f0e6"}">${c}</div>`).join("");
    S.postN = 0;
    const rs = k.research || S.research;
    if (rs && (rs.opportunity || (rs.competitors || []).length)) {
      $("#rLearned").hidden = false;
      $("#rLearned").innerHTML = [rs.opportunity ? `<div><b>The gap you can own:</b> ${esc(rs.opportunity)}</div>` : "",
        (rs.competitors || []).length ? `<div><b>Up against:</b> ${esc(rs.competitors.join(", "))}</div>` : "",
        (rs.category_cliches || []).length ? `<div><b>What we avoided:</b> ${esc(rs.category_cliches.slice(0, 3).join(" · "))}</div>` : ""].join("");
    }
    if (k.limited) {
      $("#rLearned").hidden = false;
      $("#rLearned").innerHTML += "<div><b>Good to know:</b> we were very busy today, so this is a simpler version. Make it again tomorrow for our best lines.</div>";
    }
    const TYPE = { product: "Product showcase", meme: "Meme", tips: "Tip", story: "Customer story", offer: "Offer", bts: "Behind the scenes", festive: "Festive" };
    $("#rPosts").innerHTML = k.posts.map((p, i) => `<div class="pcard" data-i="${i}"><div class="img ph shimmer"></div><p class="ptype">${esc(TYPE[p.type] || "")}</p><p>${esc(p.caption || "")}</p></div>`).join("");
    $("#rFacts").innerHTML = [`${k.reel.length} scenes, one story`, `Voiceover in ${S.brief.language}`, "Captions burned in — works on mute", "Ends on your tagline"].map((t) => `<div>${esc(t)}</div>`).join("");
    S.phone = NK.phone($("#rPhone"), { brand: S.brief.brand, caption: k.posts[0]?.caption || k.idea.line });
    S.phone.status("being cut right now");
    $$("#chapDots button")[0].classList.add("ready");
  }
  function lum(hex) { const n = parseInt(hex.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; }

  /* ------------------------------------------------------------------ events */
  const H = {
    async run(d) { S.run_id = d.run_id; $("#openPitch").href = `pitch.html?run=${d.run_id}`; $("#openEdit").href = `edit.html?run=${d.run_id}`; $("#openHq").href = `hq.html?brand=${encodeURIComponent(S.brief.brand)}`; },
    async stage(d) {
      if (d.stage === "think") making("Reading your <em>brief</em>", "Looking at your product, your audience and what India is talking about.", 0.12);
      if (d.stage === "make") making("Making your <em>campaign</em>", "Photo, posts, the ad — coming up.", 0.55);
    },
    async thinking(d) {
      if (S.revising) { $("#cdMsgs .msg.work")?.remove(); addMsg(d.queue > 0 ? `On it — starting in ${d.queue}s…` : "On it…", "work"); return; }
      if (d.queue > 0) countdown(d.queue, "Finding the <em>big idea</em>", "Our creative director is thinking");
      else making("Finding the <em>big idea</em>", "Our creative director is thinking…", 0.3);
    },
    async web(d) {
      const bits = [d.pages ? `${d.pages} page${d.pages > 1 ? "s" : ""} of your website` : "", d.brand_news ? `${d.brand_news} news stories about you` : "",
        d.category_news ? `${d.category_news} stories from your category` : ""].filter(Boolean);
      if (bits.length) making("Reading the <em>web</em>", `Read ${bits.join(" · ")}.`, 0.14);
    },
    async research(d) {
      const f = d.facts || {};
      making(d.site ? "Reading your <em>brand</em>" : "Studying your <em>category</em>", f.opportunity ? `Found it: ${f.opportunity}` : "Products, competitors, what everyone else says.", 0.22);
      S.research = f;
    },
    async routes(d) {
      $("#mkRoutes").innerHTML = d.routes.map((r) => `<span>${esc(r.name)}</span>`).join("");
      gsap.from("#mkRoutes span", { y: 16, autoAlpha: 0, stagger: 0.15, duration: 0.6, ease: "expo.out" });
      making("Exploring <em>three routes</em>", "Three genuinely different ideas. Only one gets made.", 0.3);
    },
    async chosen(d) {
      $$("#mkRoutes span").forEach((el, i) => el.classList.add(i === d.index ? "win" : "lose"));
      making(`Going with <em>${esc(d.route.name)}</em>`, d.why || "Our executive creative director made the call.", 0.38);
      await new Promise((r) => setTimeout(r, 1600));
    },
    async reply(d) {
      $("#cdMsgs .msg.work")?.remove();
      addMsg(d.text, "them");
      if (d.ok) addMsg("Remaking the ad and posts…", "work");
    },
    async draft(d) {
      clearInterval(timer);
      $("#mkLine").textContent = `“${d.line}”`;
      $("#mkTeaser span").textContent = "First draft";
      gsap.to("#mkTeaser", { autoAlpha: 1, y: 0, duration: 0.8, ease: "expo.out" });
      making("Polishing <em>every line</em>", "Our copy chief is sharpening the words. The photo shoot has started.", 0.42);
    },
    async writers(d) {
      const t = { write: ["Writing <em>every line</em> many times", "Our writers draft dozens of headlines. Most get thrown away."],
        judge: ["Picking the <em>best lines</em>", `${d.n} lines on the table. Judged with the names hidden.`],
        finish: ["Building your <em>posts</em> around them", "Captions, support lines and the ad script."] }[d.step];
      if (t) making(t[0], t[1], { write: 0.42, judge: 0.46, finish: 0.49 }[d.step]);
    },
    async art(d) {
      if (d.step === "design") making("Designing <em>your world</em>", "Our art director is turning the idea into a place, objects and lettering.", 0.5);
      else if (d.names) making("Three <em>directions</em>", d.names.join(" · "), 0.54);
    },
    async editing(d) {
      if (d.queue > 0) countdown(d.queue, "Polishing <em>every line</em>", "Our copy chief is sharpening the words");
    },
    async kit(k) {
      clearInterval(timer);
      fillKit(k);
      if (S.revising) return;
      $("#mkLine").textContent = `“${k.idea.line}”`;
      $("#mkTeaser span").textContent = "Final line";
      gsap.to("#mkTeaser", { autoAlpha: 1, y: 0, duration: 0.8, ease: "expo.out" });
      making("We've got <em>the idea.</em>", `“${k.idea.name}” — now making everything else.`, 0.5);
      setTimeout(openReveal, 2600);
    },
    async kit_wait(d) { if (!$("#reveal").classList.contains("on")) countdown(d.seconds, "Shooting the <em>photo</em>", "Waiting for the photo studio"); },
    async kit_stage(d) {
      const t = { footage: ["Selecting footage and timing cuts", 0.68], photo: ["Shooting the <em>photo</em>", 0.6], posts: ["Designing your <em>posts</em>", 0.72], reel: ["Cutting your <em>ad</em>", 0.85], package: ["Packing your <em>kit</em>", 0.95] }[d.stage];
      if (t) making(t[0], undefined, t[1]);
      if (d.stage === "reel") $("#rAdLead").textContent = "Cutting it now — almost there.";
    },
    async photo(d) { S.phone && S.phone.showFrame(d.url); },
    async post(p) { /* the server's draft render; the client's styled posts are drawn when production finishes */ },
    async reel(d) {
      if (S.remake !== undefined) { S.reelWorld = S.remake; S.remake = undefined; const v = $("#rPhone video"); if (v) { v.src = d.url; v.poster = d.poster; } $("#dlFilm").href = d.url; dirBar(); BM.toast("Your ad now matches this look."); return; }
      const v = S.phone.setVideo(d.url, d.poster);
      if (cur !== 1) v.pause();
      $("#rAdLead").textContent = `${Math.round(d.duration)} seconds. Vertical. Voiceover and captions included — it works with or without sound.`;
      const a = $("#dlFilm"); a.href = d.url; a.removeAttribute("aria-disabled");
      $$("#chapDots button")[1].classList.add("ready");
    },
    async package(d) {
      S.packageUrl = d.url;
      await stylePosts(); S.reelWorld = S.doc?.look.world || 0; if (S.doc) dirBar();
      const a = $("#dlKit"); a.href = d.url; a.removeAttribute("aria-disabled");
      $("#openPitch").removeAttribute("aria-disabled");
      $("#openEdit").removeAttribute("aria-disabled");
      $$("#chapDots button").forEach((b) => b.classList.add("ready"));
    },
    async warn(d) { console.warn(d.msg); },
    async error(d) {
      if (S.remake !== undefined) { S.remake = undefined; dirBar(); BM.toast("The ad couldn't be remade just now. Please try again.", 5000); return; }
      $("#making").classList.remove("on");
      $("#briefSec").style.display = "";
      keepJob(null); $("#goBtn").disabled = false;
      $("#briefSec .oops")?.remove();
      $("#briefSec").insertAdjacentHTML("afterbegin", `<div class="oops" role="alert"><b>We couldn't finish it.</b> ${esc(d.msg)}</div>`);
      scrollTo({ top: 0, behavior: "smooth" });
    },
    async cancelled() {
      keepJob(null); clearInterval(timer);
      $("#making").classList.remove("on"); $("#goBtn").disabled = false; $("#briefSec").style.display = "";
      BM.toast("Stopped. Your answers are still here.");
    },
    async done(d) {
      if (!job && !S.revising) return;  // a remade ad
      keepJob(null); clearDraft();
      $("#goBtn").disabled = false;
      if (S.revising) {
        S.revising = false;
        $("#cdMsgs .msg.work")?.remove();
        if (d.version) addMsg(`Version ${d.version} is ready — have a look.`, "them");
        await stylePosts();
        $("#cdForm button").disabled = false;
        go(0);
      }
    },
  };

  let job = null;
  const keepJob = (id) => { job = id; try { id ? sessionStorage.setItem("bm_job", JSON.stringify({ id, brief: S.brief })) : sessionStorage.removeItem("bm_job"); } catch (_) {} };
  $("#mkStop").addEventListener("click", async () => {
    if (!(await BM.ask("Stop making this campaign?", "What's done so far is thrown away. Your answers stay.", "Stop", { no: "Keep going" }))) return;
    try { await api(`/api/jobs/${job}/cancel`, { method: "POST" }); } catch (_) {}
    H.cancelled();
  });
  async function resume() {  // the page was refreshed while a campaign was being made
    let j = null;
    try { j = JSON.parse(sessionStorage.getItem("bm_job") || "null"); } catch (_) {}
    if (!j) return;
    try { if ((await api(`/api/jobs/${j.id}`)).done) throw 0; } catch (_) { keepJob(null); return; }
    S = { brief: j.brief }; job = j.id;
    gsap.set("#mkTeaser", { autoAlpha: 0, y: 10 }); gsap.set("#mkBar", { scaleX: 0 });
    $("#mkFor").textContent = `A campaign for ${j.brief.brand}`;
    $("#making").classList.add("on");
    listen(j.id);
  }
  function closeReveal() {
    $("#reveal").classList.remove("on"); $("#chapNav").classList.remove("on");
    $("#cdOpen").classList.remove("on"); $("#cd").classList.remove("on"); $("#cdScrim").classList.remove("on");
    const v = $("#rPhone video"); if (v) v.pause();
    scrollTo(0, 0);
  }

  function listen(jobId) {
    const queue = [];
    let busy = false, seen = -1;
    const pump = async () => {
      if (busy) return;
      busy = true;
      while (queue.length) { const { type, data } = queue.shift(); try { await H[type](data); } catch (e) { console.error(type, e); } }
      busy = false;
    };
    const es = new EventSource(`/api/jobs/${jobId}/events`);
    Object.keys(H).forEach((type) => es.addEventListener(type, (e) => {
      const id = +e.lastEventId;
      if (id <= seen) return;
      seen = id;
      queue.push({ type, data: JSON.parse(e.data) });
      pump();
    }));
    es.addEventListener("end", () => es.close());
  }

  /* the posts, drawn in the styles the client picked, with their real product (same renderer as the Edit Room) */
  async function stylePosts() {
    if (!window.NKR || !S.run_id) return;
    let doc;
    try { doc = (await api(`/api/runs/${S.run_id}/editor`)).doc; } catch (e) { return; }
    S.doc = doc;
    await NKR.loadWorld(doc); dirBar();
    await Promise.all([NKR.image(doc.brand.logo), ...(doc.library || []).filter((a) => !a.video).map((a) => NKR.image(a.url))]);
    (doc.posts || []).forEach((p, i) => {
      const card = $$("#rPosts .pcard")[i]; if (!card) return;
      const cv = document.createElement("canvas"); cv.width = 1080; cv.height = 1350;
      NKR.slide(cv.getContext("2d"), 1080, 1350, doc, p, 0, 1);
      const box = card.querySelector(".img"); box.className = "img"; box.innerHTML = ""; box.appendChild(cv);
      card.querySelector(".acts")?.remove();
      card.insertAdjacentHTML("beforeend", `<div class="acts"><button data-png="${i}">Download</button>${doc.worlds && doc.look.theme === "world" ? `<button data-move="${i}">Video</button>` : ""}<a href="edit.html?run=${S.run_id}&set=posts&i=${i}">Edit</a><button data-copy="${esc((p.caption || "") + " " + (doc.hashtags || []).join(" "))}">Copy caption</button></div>`);
      gsap.from(cv, { scale: 0.92, autoAlpha: 0, duration: 0.7, ease: "back.out(1.6)", delay: i * 0.08 });
    });
    $$("#chapDots button")[2].classList.add("ready");
  }
  /* three directions: the client picks, everything follows */
  function dirBar() {
    const ws = S.doc.worlds || [], bar = $("#dirBar"); bar.hidden = ws.length < 2 || S.doc.look.theme !== "world"; if (bar.hidden) return;
    const on = S.doc.look.world || 0;
    bar.innerHTML = `<div class="dirs3">${ws.map((w, i) => `<button type="button" data-dir="${i}" class="${i === on ? "on" : ""}" aria-pressed="${i === on}"><i style="background:${w.pal.main}"></i><i style="background:${w.pal.accent}"></i><i style="background:${w.pal.second}"></i><b>${esc(w.name)}</b></button>`).join("")}</div>
      <p>${esc(ws[on].why)}${on !== (S.reelWorld ?? 0) ? ' <button type="button" class="linkbtn" id="reelToo">Remake the ad in this look</button>' : ""}</p>`;
  }
  $("#dirBar").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-dir]");
    if (b) {
      const w = S.doc.worlds[+b.dataset.dir]; S.doc.look.world = +b.dataset.dir; S.doc.look.palette = [w.pal.main, w.pal.ink, w.pal.paper];
      const tr = ["cut"].concat(w.motion || []); S.doc.reel.scenes.forEach((x, k) => { x.transition = k ? tr[k % tr.length] : "cut"; });
      await NKR.loadWorld(S.doc); dirBar();
      $$("#rPosts .pcard canvas").forEach((cv, i) => NKR.slide(cv.getContext("2d"), cv.width, cv.height, S.doc, S.doc.posts[i], 0, 1));
      try { await api(`/api/runs/${S.run_id}/editor`, { method: "PUT", body: JSON.stringify(S.doc) }); } catch (_) { BM.toast("That choice wasn't saved. Please pick it again."); }
    }
    if (e.target.id === "reelToo") {
      e.target.disabled = true; e.target.textContent = "Remaking the ad… about a minute";
      try {
        const { job_id } = await api(`/api/runs/${S.run_id}/editor/reel`, { method: "POST" });
        S.remake = S.doc.look.world; listen(job_id);
      } catch (_) { BM.toast("Open the Edit Room and choose Download, Reel video.", 5000); dirBar(); }
    }
  });
  /* a post comes alive when you point at it */
  let alive = 0;
  $("#rPosts").addEventListener("pointerenter", (e) => {
    const card = e.target.closest?.(".pcard"), cv = card && e.target === card && card.querySelector("canvas"); if (!cv || !S.doc?.worlds || S.doc.look.theme !== "world" || NK.reduce) return;
    const i = $$("#rPosts .pcard").indexOf(card), me = ++alive, t0 = performance.now(), g = cv.getContext("2d");
    const step = () => { const t = (performance.now() - t0) / 1000; if (me !== alive || t > 5) { NKR.slide(g, cv.width, cv.height, S.doc, S.doc.posts[i], 0, 1); return; } NKR.motion(g, cv.width, cv.height, S.doc, S.doc.posts[i], t, 6); requestAnimationFrame(step); };
    step();
  }, true);
  const postBlob = (i) => new Promise((r) => $$("#rPosts .pcard canvas")[i].toBlob(r, "image/png"));
  const saveBlob = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); };
  const slug = () => (S.brief.brand || "brandmythus").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-png]");
    if (b) { saveBlob(await postBlob(+b.dataset.png), `${slug()}-post-${+b.dataset.png + 1}.png`); return; }
    const mv = e.target.closest("[data-move]");
    if (mv) { mv.disabled = true; mv.textContent = "Making…"; try { const r = await api(`/api/runs/${S.run_id}/editor/motion/${mv.dataset.move}`, { method: "POST" }); const a = document.createElement("a"); a.href = r.url; a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); } catch (_) { BM.toast("We couldn't make that video just now. Please try again."); } mv.disabled = false; mv.textContent = "Video"; return; }
    const kit = e.target.closest("#dlKit");
    if (kit && S.packageUrl && window.JSZip && S.doc) { // the ZIP carries the posts exactly as the client sees them
      e.preventDefault();
      const zip = await JSZip.loadAsync(await (await fetch(S.packageUrl)).arrayBuffer());
      Object.keys(zip.files).filter((n) => /(^|\/)posts\//.test(n)).forEach((n) => zip.remove(n));
      for (let i = 0; i < (S.doc.posts || []).length; i++) zip.file(`posts/${i + 1}-${S.doc.posts[i].type || "post"}.png`, await postBlob(i));
      saveBlob(await zip.generateAsync({ type: "blob" }), `${slug()}-campaign.zip`);
    }
  }, true);

  async function start(brief) {
    S = { brief };
    $("#briefSec .oops")?.remove();
    $("#mkRoutes").innerHTML = "";
    $("#cdOpen").classList.remove("on"); $("#cd").classList.remove("on"); $("#cdScrim").classList.remove("on");
    $("#goBtn").disabled = true;
    $("#reveal").classList.remove("on");
    $("#chapNav").classList.remove("on");
    $$("#chapDots button").forEach((b) => b.classList.remove("ready"));
    ["#dlFilm", "#dlKit", "#openPitch", "#openEdit"].forEach((s) => $(s).setAttribute("aria-disabled", "true"));
    gsap.set("#mkTeaser", { autoAlpha: 0, y: 10 });
    gsap.set("#mkBar", { scaleX: 0 });
    $("#mkFor").textContent = `A campaign for ${brief.brand}`;
    $("#making").classList.add("on");
    making("Reading your <em>brief</em>", "Our creative director is on it.", 0.05);
    try {
      const { job_id } = await api("/api/jobs", { method: "POST", body: JSON.stringify(brief) });
      keepJob(job_id);
      listen(job_id);
    } catch (err) {
      H.error({ msg: "We couldn't reach the studio. Your answers are safe - check your connection and try again." });
      $("#goBtn").disabled = false;
    }
  }

  function addMsg(text, who) {
    $("#cdMsgs").insertAdjacentHTML("beforeend", `<div class="msg ${who}">${esc(text)}</div>`);
    $("#cdMsgs").scrollTop = 1e6;
  }
  async function sendRevision(text) {
    if (!S || !S.run_id || S.revising || !text.trim()) return;
    S.revising = true;
    addMsg(text, "me");
    $("#cdInput").value = "";
    $("#cdForm button").disabled = true;
    addMsg("Thinking…", "work");
    try {
      const { job_id } = await api(`/api/runs/${S.run_id}/revise`, { method: "POST", body: JSON.stringify({ message: text }) });
      listen(job_id);
    } catch (e) { S.revising = false; $("#cdForm button").disabled = false; $("#cdMsgs .msg.work")?.remove(); addMsg("I could not reach the studio. Try again?", "them"); }
  }
  $("#cdForm").addEventListener("submit", (e) => { e.preventDefault(); sendRevision($("#cdInput").value); });
  $("#cdChips").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) sendRevision(b.textContent); });
  const openChat = () => { $("#cd").classList.add("on"); $("#cdScrim").classList.add("on"); setTimeout(() => $("#cdInput").focus(), 300); };
  const closeChat = () => { $("#cd").classList.remove("on"); $("#cdScrim").classList.remove("on"); };
  $("#cdOpen").addEventListener("click", openChat);
  $("#cdClose").addEventListener("click", closeChat);
  $("#cdScrim").addEventListener("click", closeChat);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#cd").classList.contains("on")) closeChat(); });

  document.addEventListener("click", (e) => {
    if (e.target.closest("#altsBtn")) $("#alts").classList.toggle("on");
    const alt = e.target.closest("[data-alt]");
    if (alt && S && S.kit) {
      const a = S.kit.alternatives[+alt.dataset.alt];
      start({ ...S.brief, direction: `${a.name} - ${a.line || ""} - ${a.summary || ""}` });
    }
    const c = e.target.closest("[data-copy]");
    if (c) { navigator.clipboard?.writeText(c.dataset.copy); c.textContent = "Copied ✓"; setTimeout(() => (c.textContent = "Copy caption"), 1400); }
    if (e.target.closest("#againBtn")) { clearDraft(); location.href = "studio.html?new=1"; }
  });
  resume();
})();
