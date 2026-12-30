/* Brand HQ: brands, commands (POST / REFRESH / REPORT), live 8-step runs, intelligence, results, learning. */
(function () {
  const { api, esc } = NK;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  let current = null, busy = false;
  const STEP_LABELS = ["Analysing growth data", "Finding the best opportunity", "Choosing the campaign theme", "Developing the concept",
    "Creating the assets", "Validating brand & quality", "Preparing to publish", "Tracking & learning"];

  /* ------------------------------------------------------------------ brands */
  async function loadBrands(select) {
    const list = await api("/api/brands");
    $("#brandList").innerHTML = list.map((b) => `<button data-id="${b.id}"><b>${esc(b.brand)}</b><small>${esc(b.objective || "")}${b.autopilot ? ' · <span class="ap">autopilot</span>' : ""}</small></button>`).join("")
      || '<p class="dim" style="font-size:13px">No brands yet.</p>';
    const id = select || (current && current.brand.id) || (list[0] && list[0].id);
    if (id) openBrand(id); else { $("#emptyHq").hidden = false; $("#bview").hidden = true; }
  }
  $("#brandList").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) openBrand(b.dataset.id); });

  async function openBrand(id) {
    current = await api(`/api/brands/${id}`);
    $$("#brandList button").forEach((b) => b.classList.toggle("on", b.dataset.id === id));
    $("#emptyHq").hidden = true;
    $("#bview").hidden = false;
    render();
  }

  function render() {
    const { brand: b, posts, learnings, autopilot } = current;
    $("#bName").textContent = b.brand;
    $("#bMeta").textContent = `${b.product} · ${b.region || ""} · ${b.language} · goal: ${b.objective}`;
    $("#bPos").textContent = (b.brain && b.brain.positioning) || "Learning the brand…";
    $("#autoToggle").checked = !!b.autopilot;
    $("#autoNote").textContent = b.autopilot ? `Drafts ${b.cadence || 3} campaigns a week for your approval` : "Off — runs only when you command";

    // what's working
    const L = learnings || {};
    if (!L.measured) {
      $("#works").innerHTML = `<p class="works-empty">${L.posts ? `${L.posts} campaign${L.posts > 1 ? "s" : ""} made. ` : ""}Log results for a posted campaign (views, likes, shares, saves) and Nukkad starts learning which emotions, themes and formats grow <b>${esc(b.brand)}</b> — every next POST uses it.</p>`;
    } else {
      const rows = [...(L.works || []), ...(L.doesnt || [])];
      $("#works").innerHTML = `<p class="dim" style="margin:0 0 10px;font-size:14px">${L.measured} measured campaign${L.measured > 1 ? "s" : ""} · average score ${L.avg}${L.best_post ? ` · best: “${esc(L.best_post.title)}”` : ""}</p>` +
        (rows.length ? rows.map((r) => {
          const pct = Math.min(50, Math.abs(r.lift - 1) * 100);
          return `<div class="lift"><span>${esc(r.attribute)}: <b style="color:var(--bone)">${esc(r.value)}</b></span><div class="bar"><i class="${r.lift >= 1 ? "up" : "down"}" style="width:${pct}%"></i></div><span class="v">${r.lift >= 1 ? "+" : ""}${Math.round((r.lift - 1) * 100)}%</span></div>`;
        }).join("") : '<p class="works-empty">Need a few more results to see patterns.</p>');
    }

    // posts
    $("#posts").innerHTML = posts.length ? posts.map(postRow).join("") : '<p class="works-empty">No campaigns yet. Type <b>POST</b> above.</p>';

    // brain
    const br = b.brain || {};
    const ap = br.audience_psychology || {};
    $("#brain").innerHTML = br.positioning ? `<div class="kv">
      <div><b>Audience reality</b>${esc(ap.daily_reality || "")}</div>
      <div><b>Needs · fears · aspirations</b>${esc([...(ap.needs || []).slice(0, 2), ...(ap.fears || []).slice(0, 1), ...(ap.aspirations || []).slice(0, 1)].join(" · "))}</div>
      <div><b>Emotions to own</b><div class="chips3">${(br.emotional_appeal || []).map((x) => `<span>${esc(x)}</span>`).join("")}</div></div>
      <div><b>Competitors</b>${(br.competitors || []).map((c) => `${esc(c.name)} <span class="dim">— gap: ${esc(c.weakness || "")}</span>`).join("<br>")}</div>
      <div><b>North star</b>${esc((br.objectives || {}).north_star || "")}</div>
      <div><b>Voice · never</b>${esc(br.voice || "")} · <span class="dim">${esc((br.never || []).slice(0, 2).join(", "))}</span></div></div>` : '<p class="works-empty">Learning…</p>';

    // culture
    const cu = b.culture || {};
    $("#culture").innerHTML = cu.identity ? `<div class="kv">
      <div><b>Identity</b>${esc(cu.identity)}</div>
      <div><b>How they talk</b>${esc((cu.language || {}).style || "")}<div class="chips3" style="margin-top:6px">${((cu.language || {}).phrases || []).slice(0, 5).map((x) => `<span>“${esc(x)}”</span>`).join("")}</div></div>
      <div><b>Everyday life</b>${esc(cu.urban_rural || "")}</div>
      <div><b>Moments ahead</b>${(cu.moments || []).map((m) => `${esc(m.name)} <span class="dim">(${esc(m.date || "")}) — ${esc(m.angle || "")}</span>`).join("<br>")}</div>
      <div><b>Memes they share</b>${esc((cu.memes || []).join(" · "))}</div>
      <div><b>Must never feel like</b>${esc(cu.native_test || "")}</div></div>` : '<p class="works-empty">Studying…</p>';

    // market watch
    const it = b.intel || {};
    $("#watch").innerHTML = `<div class="watch-cols">
      <div><b class="mono dim" style="font-size:10px;letter-spacing:.1em">TRENDING NOW</b><ul style="margin-top:10px">${(it.trends || []).slice(0, 8).map((t) => `<li>${esc(t.term)} <small>${esc(t.lifecycle)}</small></li>`).join("") || "<li class='dim'>—</li>"}</ul></div>
      <div><b class="mono dim" style="font-size:10px;letter-spacing:.1em">COMING UP</b><ul style="margin-top:10px">${(it.moments || []).map((m) => `<li>${esc(m.name)} <small>in ${m.days_away} days</small></li>`).join("") || "<li class='dim'>—</li>"}</ul></div>
      <div><b class="mono dim" style="font-size:10px;letter-spacing:.1em">COMPETITOR NEWS · 7 DAYS</b><ul style="margin-top:10px">${(it.competitor_news || []).slice(0, 6).map((n) => `<li><a href="${NK.safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><small>${esc(n.competitor)}</small></li>`).join("") || "<li class='dim'>No coverage this week</li>"}</ul></div>
    </div><p class="dim" style="font-size:12px;margin:14px 0 0">${it.updated ? "Updated " + new Date(it.updated * 1000).toLocaleString() : ""}</p>`;

    // autopilot log
    const pub = autopilot.publishing || {};
    $("#autolog").innerHTML = `<p class="dim" style="font-size:14px;margin:0 0 12px">Checks every ${autopilot.interval_min} min · Publishing: ${pub.instagram ? "Instagram connected" : "not connected — add " + esc((pub.missing || []).join(", ")) + " to .env to auto-publish"}</p>
      <ul class="log">${(autopilot.log || []).map((l) => `<li>${esc(l)}</li>`).join("") || "<li class='dim'>Nothing yet.</li>"}</ul>`;
  }

  function postRow(p) {
    const m = p.metrics || {};
    const img = p.assets && p.assets.poster ? `<img src="${p.assets.poster}" alt="">` : "<div></div>";
    return `<div class="prow" data-id="${p.id}">${img}
      <div><span class="status ${esc(p.status)}">${esc(p.status.replace("_", " "))}</span>
        <b>${esc(p.title)}</b><div class="meta">“${esc(p.line || "")}” · ${esc((p.opportunity || {}).type || "")} · ${esc((p.attributes || {}).emotion || "")} · ${esc((p.attributes || {}).format || "")} · QA ${p.qa ? p.qa.score : "–"}</div>
        <div class="why">${esc((p.plan || {}).why || "")}</div>
        ${m.views ? `<div class="meta">Results: ${m.views} views · ${m.likes} likes · ${m.shares} shares · ${m.saves} saves${m.sales ? " · " + m.sales + " sales" : ""}</div>` : ""}
      </div>
      <div class="acts">${p.score != null ? `<span class="score">${p.score}</span><span class="dim" style="font-size:11px">score</span>` : ""}
        <a href="edit.html?run=${p.run_id}">Edit &amp; download</a><a href="pitch.html?run=${p.run_id}" data-wipe>Presentation</a>
        ${p.assets && p.assets.package ? `<a href="${p.assets.package}" download>Download kit</a>` : ""}
        ${p.status === "awaiting_approval" ? `<button data-approve="${p.id}">Approve</button><button data-reject="${p.id}">Reject</button>` : ""}
        <button data-log="${p.id}">${m.views ? "Update results" : "Log results"}</button></div>
      <form class="mform" data-form="${p.id}">${["views", "likes", "comments", "shares", "saves", "clicks", "sales"].map((k) => `<input type="number" min="0" name="${k}" placeholder="${k}" value="${m[k] || ""}">`).join("")}<button type="submit">Save</button></form>
    </div>`;
  }

  /* ------------------------------------------------------------------ commands */
  async function runCommand(text) {
    if (!current || busy || !text.trim()) return;
    busy = true;
    $("#cmdGo").disabled = true;
    const { job_id, command } = await api(`/api/brands/${current.brand.id}/command`, { method: "POST", body: JSON.stringify({ text }) });
    startRun(command, text);
    listen(job_id);
  }
  $("#cmdForm").addEventListener("submit", (e) => { e.preventDefault(); runCommand($("#cmdInput").value || "POST"); $("#cmdInput").value = ""; });
  $$(".cmd-hints button").forEach((b) => b.addEventListener("click", () => runCommand(b.dataset.cmd)));

  let t0 = 0, clock = null;
  function startRun(command, text) {
    $("#run").hidden = false;
    $("#runTitle").innerHTML = command === "POST" ? `POST <em>${esc(text.replace(/^post\s*/i, "") || "— the engine decides")}</em>` : `${command}`;
    $("#steps").innerHTML = command === "POST" ? STEP_LABELS.map((l, i) => `<li data-n="${i + 1}"><i></i><span>${i + 1}. ${l}</span><span class="note"></span></li>`).join("") : "";
    $("#runBody").innerHTML = "";
    t0 = Date.now();
    clearInterval(clock);
    clock = setInterval(() => ($("#runTime").textContent = `${Math.round((Date.now() - t0) / 1000)}s`), 1000);
    $("#run").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function stepLi(d) {
    let li = $(`#steps li[data-n="${d.n}"]`);
    if (!li || d.n === 0) {
      li = $$("#steps li").find((x) => x.dataset.label === d.label);
      if (!li) { $("#steps").insertAdjacentHTML("beforeend", `<li data-n="${d.n}" data-label="${esc(d.label)}"><i></i><span>${esc(d.label)}</span><span class="note"></span></li>`); li = $("#steps").lastElementChild; }
    }
    return li;
  }

  const H = {
    step(d) {
      const li = stepLi(d);
      li.classList.toggle("run", d.state === "run");
      li.classList.toggle("done", d.state === "done");
      if (d.note) li.querySelector(".note").textContent = d.note;
    },
    opportunities(d) {
      $("#runBody").insertAdjacentHTML("beforeend", `<div class="ops">${d.opportunities.map((o, i) => `<div class="op ${i === d.pick ? "pick" : ""}"><span class="t">${i === d.pick ? "★ chosen · " : ""}${esc(o.type)}</span><b>${esc(o.title)}</b><span>${esc(o.why_now || "")}</span><span class="bars"><span>impact ${o.impact}</span><span>confidence ${o.confidence}</span></span></div>`).join("")}</div>
        <div class="decision"><b>Growth read:</b> ${esc(d.growth_read || "")}<br><b>Why this move:</b> ${esc(d.why || "")}<br><b>Success looks like:</b> ${esc(d.kpi || "")} · <b>Post:</b> ${esc(d.post_time || "")}</div>`);
    },
    creative_routes(d) {
      const li = $('#steps li[data-n="4"] .note');
      if (li) li.textContent = "Exploring routes: " + d.routes.map((r) => r.name).join(" · ");
    },
    qa() {},
    campaign(p) {
      const a = p.assets || {};
      $("#runBody").insertAdjacentHTML("beforeend", `<div class="result"><div id="runPhone"></div><div>
        <span class="mono dim">The campaign</span><h3>${esc(p.title)}</h3><span class="line">“${esc(p.line)}”</span>
        <div class="qa"><span>Quality <b>${p.qa.score}/100</b></span><span>Brand fit ${p.qa.brand_consistency ?? "–"}/10</span><span>Cultural fit ${p.qa.cultural_fit ?? "–"}/10</span><span>Safety ${p.qa.safety ?? "–"}/10</span></div>
        <div class="thumbs4">${(a.posts || []).map((x) => `<img src="${x.url}" alt="">`).join("")}</div>
        <p class="dim" style="font-size:14px;max-width:60ch">${esc(p.caption)}</p>
        <div class="deliver"><a class="btn primary" href="edit.html?run=${p.run_id}">Edit &amp; download in the Edit Room</a><a class="btn" href="${a.package}" download>Download kit (.zip)</a><a class="btn" href="pitch.html?run=${p.run_id}" data-wipe>Presentation</a>
        <button class="btn" data-posted="${p.id}">I've posted it</button></div></div></div>`);
      NK.phone($("#runPhone"), { brand: current.brand.brand, caption: p.caption }).setVideo(a.reel, a.poster);
    },
    report(r) {
      $("#runBody").insertAdjacentHTML("beforeend", `<div class="decision"><b>${esc(r.headline || "")}</b><br><br><b>Working:</b> ${esc((r.working || []).join(" · "))}<br><b>Not working:</b> ${esc((r.not_working || []).join(" · "))}<br><b>Next moves:</b> ${esc((r.next_moves || []).join(" · "))}</div>`);
    },
    error(d) { $("#runBody").insertAdjacentHTML("beforeend", `<div class="oops">${esc(d.msg)}</div>`); },
    async done() {
      clearInterval(clock);
      $("#runTitle").innerHTML += ' <em style="font-size:.6em">· done</em>';
      busy = false;
      $("#cmdGo").disabled = false;
      await loadBrands(current.brand.id);
    },
  };

  function listen(jobId) {
    const es = new EventSource(`/api/jobs/${jobId}/events`);
    let seen = -1;
    Object.keys(H).forEach((type) => es.addEventListener(type, (e) => {
      if (+e.lastEventId <= seen) return;
      seen = +e.lastEventId;
      try { H[type](JSON.parse(e.data)); } catch (err) { console.error(type, err); }
    }));
    es.addEventListener("end", () => es.close());
  }

  /* ------------------------------------------------------------------ results, approvals, autopilot */
  document.addEventListener("click", async (e) => {
    const lg = e.target.closest("[data-log]");
    if (lg) $(`form[data-form="${lg.dataset.log}"]`).classList.toggle("on");
    const ap = e.target.closest("[data-approve],[data-reject],[data-posted]");
    if (ap && current) {
      const id = ap.dataset.approve || ap.dataset.reject || ap.dataset.posted;
      const status = ap.dataset.reject ? "rejected" : ap.dataset.posted ? "posted" : "ready";
      await api(`/api/brands/${current.brand.id}/posts/${id}/status`, { method: "POST", body: JSON.stringify({ status }) });
      if (ap.dataset.posted) ap.textContent = "Marked as posted ✓ — log results when they come in";
      openBrand(current.brand.id);
    }
  });
  document.addEventListener("submit", async (e) => {
    const f = e.target.closest("form[data-form]");
    if (!f || !current) return;
    e.preventDefault();
    const body = Object.fromEntries($$("input", f).map((i) => [i.name, +i.value || 0]));
    await api(`/api/brands/${current.brand.id}/posts/${f.dataset.form}/metrics`, { method: "POST", body: JSON.stringify(body) });
    openBrand(current.brand.id);
  });
  $("#autoToggle").addEventListener("change", async (e) => {
    if (!current) return;
    await api(`/api/brands/${current.brand.id}`, { method: "PATCH", body: JSON.stringify({ autopilot: e.target.checked }) });
    loadBrands(current.brand.id);
  });

  /* ------------------------------------------------------------------ new brand */
  const ids = { logo_id: "", product_id: "" };
  const openModal = async () => {
    $("#modal").classList.add("on");
    try { // brands already briefed in the studio fill the form in one click
      const recent = await api("/api/briefs/recent");
      $("#importRow").hidden = !recent.length;
      $("#importPills").innerHTML = recent.map((b, i) => `<button type="button" data-imp="${i}">${esc(b.brand)}</button>`).join("");
      $("#importPills").onclick = (e) => {
        const btn = e.target.closest("[data-imp]"); if (!btn) return;
        const b = recent[+btn.dataset.imp];
        $("#fBrand").value = b.brand; $("#fProduct").value = b.product; $("#fTruth").value = b.truth;
        $("#fAudience").value = b.audience || ""; $("#fWebsite").value = b.website || "";
        if (b.language) $("#fLanguage").value = b.language;
        $$("#fTone button").forEach((t) => t.classList.toggle("on", (b.tone || []).includes(t.dataset.v)));
        if (!$$("#fTone .on").length) $$("#fTone button")[1].classList.add("on");
        ids.logo_id = b.logo_id || ""; ids.product_id = b.product_id || "";
        $$("#importPills button").forEach((x) => x.classList.toggle("on", x === btn));
      };
    } catch (_) {}
  };
  $("#newBrandBtn").addEventListener("click", openModal);
  $("#emptyNew").addEventListener("click", openModal);
  $("#modalClose").addEventListener("click", () => $("#modal").classList.remove("on"));
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") $("#modal").classList.remove("on"); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") $("#modal").classList.remove("on"); });
  ["#fTone", "#fTypes", "#fStyles"].forEach((g) => $$(`${g} button`).forEach((b) => b.addEventListener("click", () => {
    b.classList.toggle("on");
    const on = $$(`${g} .on`), max = g === "#fTypes" ? 4 : g === "#fStyles" ? 3 : 9;
    if (!on.length) b.classList.add("on");
    if (on.length > max) on.find((x) => x !== b).classList.remove("on");
  })));
  $$("#brandForm .drop").forEach((drop) => {
    const input = drop.querySelector("input"), kind = input.dataset.kind;
    input.addEventListener("change", async () => {
      const file = input.files[0];
      if (!file) return;
      const fd = new FormData(); fd.append("file", file);
      const r = await fetch(`/api/upload/${kind}`, { method: "POST", body: fd });
      if (!r.ok) return alert("That image could not be uploaded.");
      ids[`${kind}_id`] = (await r.json()).id;
      drop.classList.add("has");
      drop.querySelector("img")?.remove();
      const img = new Image(); img.src = URL.createObjectURL(file); drop.appendChild(img);
    });
  });
  $("#brandForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#brandGo").disabled = true;
    const body = {
      brand: $("#fBrand").value.trim(), product: $("#fProduct").value.trim(), truth: $("#fTruth").value.trim(),
      audience: $("#fAudience").value.trim() || "young Indians", region: $("#fRegion").value.trim() || "Pan-India, urban",
      objective: $("#fObjective").value, language: $("#fLanguage").value, tone: $$("#fTone .on").map((b) => b.dataset.v),
      website: $("#fWebsite").value.trim(), ...ids, product_ids: ids.product_id ? [ids.product_id] : [],
      proof: $("#fProof").value.trim(), price: $("#fPrice").value.trim(), offer: $("#fOffer").value.trim(),
      content_types: $$("#fTypes .on").map((b) => b.dataset.v), styles: $$("#fStyles .on").map((b) => b.dataset.v),
    };
    try {
      const { brand, job_id } = await api("/api/brands", { method: "POST", body: JSON.stringify(body) });
      $("#modal").classList.remove("on");
      $("#brandForm").reset();
      $("#brandGo").disabled = false;
      await loadBrands(brand.id);
      busy = true;
      startRun("LEARNING", "");
      $("#runTitle").innerHTML = `Learning <em>${esc(brand.brand)}</em>`;
      listen(job_id);
    } catch (err) { $("#brandGo").disabled = false; alert(err.message); }
  });

  (async () => {
    try { const h = await api("/api/health"); $("#engineInfo").textContent = h.engine + (h.pro ? " · full studio" : ""); } catch (_) {}
    loadBrands();
  })();
})();
