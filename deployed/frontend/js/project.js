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
  (async () => {
    try { const h = await api("/api/health", { timeout: 5000 }); $("#engine").innerHTML = `<i></i>Creative team online${h.pro ? " · full studio" : ""}`; S0.engine = h.engine; S0.pro = h.pro; $("#cdEngine").textContent = `Powered by ${h.engine}`; }
    catch (_) { $("#engine").innerHTML = '<i style="background:var(--kumkum)"></i>Offline — start the server'; }
  })();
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
      } catch (e) { alert(`${f.name} could not be uploaded.`); }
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
    } catch (e) { drop.classList.remove("has"); img.remove(); alert("That image could not be uploaded."); }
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
  function showStep(n) {
    if (n > 0 && !checkFacts()) return;
    step = n;
    $$(".step").forEach((f) => f.classList.toggle("on", +f.dataset.step === n));
    $$("#stepsH button").forEach((b) => { b.classList.toggle("on", +b.dataset.go === n); b.classList.toggle("done", +b.dataset.go < n); });
    if (n === 1) previews();
    $("#brief").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function checkFacts() {
    let ok = true;
    ["#brand", "#product", "#truth"].forEach((id) => { const bad = $(id).value.trim().length < (id === "#truth" ? 3 : id === "#product" ? 2 : 1); $(id).closest(".q").classList.toggle("bad", bad); ok = ok && !bad; });
    if (!ok) { showStepRaw(0); $(".q.bad input").focus(); }
    return ok;
  }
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
  let pvH = 0;
  function previews() {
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

  /* step 4: Groq reads the whole brief and plays it back; the client corrects it; only then do we make anything */
  const TYPE_NAME = { product: "Product showcase", meme: "Meme / relatable", tips: "Tip / how-to", story: "Customer story", offer: "Offer / launch", bts: "Behind the scenes", festive: "Festive / moment" };
  let draftBrief = null;
  $("#brief").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!checkFacts()) return;
    draftBrief = collect();
    const btn = $("#goBtn"); btn.classList.add("busy"); const label = btn.firstChild.textContent; btn.firstChild.textContent = "Reading your brief… ";
    try {
      const { understood: u } = await api("/api/understand", { method: "POST", body: JSON.stringify(draftBrief) });
      $("#uProduct").value = u.product || ""; $("#uBuyer").value = u.buyer || ""; $("#uWhy").value = u.why_buy || "";
      $("#uFacts").value = (u.facts || []).join("\n"); $("#uOffer").value = u.offer || ""; $("#uTone").value = u.tone || "";
      $("#uAvoid").value = (u.avoid || []).join("\n");
      $("#uPlan").innerHTML = (u.post_plan || []).map((x) => `<div class="pl" data-type="${esc(x.type)}"><span>${esc(TYPE_NAME[x.type] || x.type)}</span><textarea rows="2">${esc(x.angle)}</textarea></div>`).join("");
      $("#pbFallback").hidden = !u.fallback;
      $("#pbAsk").hidden = !(u.unclear || []).length;
      $("#pbAsk").innerHTML = (u.unclear || []).length ? `<b>A quick question before we start</b>${u.unclear.map((q, i) => `<label>${esc(q)}<input data-q="${i}" maxlength="200" placeholder="Your answer (optional)"></label>`).join("")}` : "";
      draftBrief.understood = u;
      $("[data-go='3']").disabled = false;
      showStepRaw(3); $$("#stepsH button").forEach((b) => b.classList.toggle("done", +b.dataset.go < 3));
      $("#brief").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) { alert("We couldn't read your brief just now. Please check your connection and try again."); console.warn(err); }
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
    start({ ...draftBrief, understood: u, clarify: answers, offer: u.offer });
  });
  // any change to the answers means the reading must be redone
  $$("[data-step='0'] input, [data-step='0'] textarea, [data-step='2'] input").forEach((el) => el.addEventListener("input", () => { $("[data-go='3']").disabled = true; }));

  function collect() {
    return {
      brand: $("#brand").value.trim(), product: $("#product").value.trim(), truth: $("#truth").value.trim(),
      audience: $("#audience").value.trim() || "young Indians", tone: $$("#tone .on").map((b) => b.dataset.v),
      language: $("#language").value, market: "IN", direction: "",
      website: $("#website").value.trim(), logo_id: S0.logo_id, product_id: S0.product_id, product_ids: S0.product_ids,
      price: $("#price").value.trim(), proof: $("#proof").value.trim(), offer: $("#offer").value.trim(),
      content_types: $$("#types .on").map((b) => b.dataset.v), styles: [...picked],
      photo_mode: ($("#photoMode .on") || {}).dataset?.v || "product", color: $("#colorAuto").checked ? "" : $("#color").value,
      humour: +$("#humour").value, premium: +$("#premium").value,
      always: $("#always").value.trim(), never: $("#never").value.trim(), inspiration: $("#inspiration").value.trim(),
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
  $("#chapDots").innerHTML = CHAPS.map(([k, l], i) => `<button data-i="${i}"><i></i><span>${l}</span></button>`).join("");
  function go(i) {
    i = Math.max(0, Math.min(CHAPS.length - 1, i));
    if (i === cur) return;
    const chaps = $$(".chap"), dir = i > cur ? 1 : -1;
    if (cur >= 0) gsap.to(chaps[cur], { autoAlpha: 0, x: -60 * dir, duration: 0.45, ease: "power2.in" });
    gsap.fromTo(chaps[i], { autoAlpha: 0, x: 60 * dir }, { autoAlpha: 1, x: 0, duration: 0.8, ease: "expo.out", delay: cur >= 0 ? 0.25 : 0 });
    const inner = chaps[i].querySelectorAll(".chap-in > *, .ad-grid > div > *");
    gsap.from(inner, { y: 26, autoAlpha: 0, duration: 0.8, ease: "expo.out", stagger: 0.05, delay: cur >= 0 ? 0.35 : 0.1 });
    cur = i;
    $$("#chapDots button").forEach((b, j) => b.classList.toggle("on", j === i));
    $("#prevBtn").disabled = i === 0;
    $("#nextBtn").innerHTML = i === CHAPS.length - 1 ? "Done ✓" : `Next: ${CHAPS[i + 1][1]} <span>→</span>`;
    const v = $("#rPhone video");
    if (v) { if (i === 1) v.play().catch(() => {}); else v.pause(); }
  }
  $("#nextBtn").addEventListener("click", () => (cur === CHAPS.length - 1 ? null : go(cur + 1)));
  $("#prevBtn").addEventListener("click", () => go(cur - 1));
  $("#chapDots").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) go(+b.dataset.i); });
  addEventListener("keydown", (e) => {
    if (!$("#reveal").classList.contains("on") || $("#cd").classList.contains("on")) return;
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
    async run(d) { S.run_id = d.run_id; $("#openPitch").href = `pitch.html?run=${d.run_id}`; $("#openEdit").href = `edit.html?run=${d.run_id}`; },
    async stage(d) {
      if (d.stage === "think") making("Reading your <em>brief</em>", "Looking at your product, your audience and what India is talking about.", 0.12);
      if (d.stage === "make") making("Making your <em>campaign</em>", "Photo, posts, the ad — coming up.", 0.55);
    },
    async thinking(d) {
      if (S.revising) { $("#cdMsgs .msg.work")?.remove(); addMsg(d.queue > 0 ? `On it — starting in ${d.queue}s…` : "On it…", "work"); return; }
      if (d.queue > 0) countdown(d.queue, "Finding the <em>big idea</em>", "Our creative director is thinking");
      else making("Finding the <em>big idea</em>", "Our creative director is thinking…", 0.3);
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
    async kit_wait(d) { if (!$("#reveal").classList.contains("on")) countdown(d.seconds, "Shooting the <em>photo</em>", "Waiting for the free image studio"); },
    async kit_stage(d) {
      const t = { photo: ["Shooting the <em>photo</em>", 0.6], posts: ["Designing your <em>posts</em>", 0.72], reel: ["Cutting your <em>ad</em>", 0.85], package: ["Packing your <em>kit</em>", 0.95] }[d.stage];
      if (t) making(t[0], undefined, t[1]);
      if (d.stage === "reel") $("#rAdLead").textContent = "Cutting it now — about 10 seconds.";
    },
    async photo(d) { S.phone && S.phone.showFrame(d.url); },
    async post(p) { /* the server's draft render; the client's styled posts are drawn when production finishes */ },
    async reel(d) {
      const v = S.phone.setVideo(d.url, d.poster);
      if (cur !== 1) v.pause();
      $("#rAdLead").textContent = `${d.duration} seconds. Vertical. Voiceover and captions included — it works with or without sound.`;
      const a = $("#dlFilm"); a.href = d.url; a.removeAttribute("aria-disabled");
      $$("#chapDots button")[1].classList.add("ready");
    },
    async package(d) {
      S.packageUrl = d.url;
      await stylePosts();
      const a = $("#dlKit"); a.href = d.url; a.removeAttribute("aria-disabled");
      $("#openPitch").removeAttribute("aria-disabled");
      $("#openEdit").removeAttribute("aria-disabled");
      $$("#chapDots button").forEach((b) => b.classList.add("ready"));
    },
    async warn(d) { console.warn(d.msg); },
    async error(d) {
      $("#making").classList.remove("on");
      $("#briefSec").style.display = "";
      $("#briefSec").insertAdjacentHTML("afterbegin", `<div class="oops"><b>Something went wrong.</b> ${esc(d.msg)}</div>`);
    },
    async done(d) {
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
    await Promise.all([NKR.image(doc.brand.logo), ...(doc.library || []).filter((a) => !a.video).map((a) => NKR.image(a.url))]);
    (doc.posts || []).forEach((p, i) => {
      const card = $$("#rPosts .pcard")[i]; if (!card) return;
      const cv = document.createElement("canvas"); cv.width = 1080; cv.height = 1350;
      NKR.slide(cv.getContext("2d"), 1080, 1350, doc, p, 0, 1);
      const box = card.querySelector(".img"); box.className = "img"; box.innerHTML = ""; box.appendChild(cv);
      card.querySelector(".acts")?.remove();
      card.insertAdjacentHTML("beforeend", `<div class="acts"><button data-png="${i}">Download</button><a href="edit.html?run=${S.run_id}&set=posts&i=${i}">Edit</a><button data-copy="${esc((p.caption || "") + " " + (doc.hashtags || []).join(" "))}">Copy caption</button></div>`);
      gsap.from(cv, { scale: 0.92, autoAlpha: 0, duration: 0.7, ease: "back.out(1.6)", delay: i * 0.08 });
    });
    $$("#chapDots button")[2].classList.add("ready");
  }
  const postBlob = (i) => new Promise((r) => $$("#rPosts .pcard canvas")[i].toBlob(r, "image/png"));
  const saveBlob = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); };
  const slug = () => (S.brief.brand || "nukkad").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-png]");
    if (b) { saveBlob(await postBlob(+b.dataset.png), `${slug()}-post-${+b.dataset.png + 1}.png`); return; }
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
      listen(job_id);
    } catch (err) {
      H.error({ msg: `${err.message} — is the server running? (python run.py)` });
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
    if (e.target.closest("#againBtn")) {
      $("#reveal").classList.remove("on");
      $("#chapNav").classList.remove("on");
      $("#cdOpen").classList.remove("on"); $("#cd").classList.remove("on"); $("#cdScrim").classList.remove("on"); $("#cdScrim").classList.remove("on");
      const v = $("#rPhone video"); if (v) v.pause();
      scrollTo(0, 0);
    }
  });
})();
