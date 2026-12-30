/* Trends: the proven board, and the few trends a brand can ride. */
(() => {
  const { api } = NK;
  const esc = NKT.esc;
  const $ = (s) => document.querySelector(s);
  const TABS = [["all", "Hottest"], ["reel", "Instagram & Reels"], ["x", "X"], ["youtube", "YouTube"], ["meme", "Memes"], ["song", "Songs"], ["search", "Searches"]];
  const SEE = { x: "See it on X", youtube: "Watch", meme: "See the meme", song: "Listen", reel: "Read the story", search: "See the search" };
  const ON = { x: "X", youtube: "YouTube", meme: "memes", song: "songs", reel: "Reels", search: "searches" };
  const ICON = { x: "𝕏", song: "♪", search: "⌕", reel: "▶", meme: "☺", youtube: "▶" };
  const ST = { new: "new", rising: "rising", fading: "fading" };
  let rows = [], tab = "all";

  function row(r) {
    const also = (r.seen_on || []).map((k) => ON[k]).filter(Boolean);
    const proof = [also.length ? `also on ${also.join(", ")}` : "", r.publishers > 1 ? `${r.publishers} publishers` : ""].filter(Boolean).join(" · ");
    return `<li>${r.picture ? `<img src="${esc(r.picture)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'xi',textContent:'${ICON[r.kind]}'}))">` : `<span class="xi" aria-hidden="true">${ICON[r.kind] || "•"}</span>`}
      <div><b>${esc(r.term)}</b>${ST[r.status] ? `<span class="tst ${r.status}">${ST[r.status]}</span>` : ""}
        ${r.about && r.about.replace(/\.$/, "") !== r.term ? `<p>${esc(r.about)}</p>` : ""}
        <p class="pf">${esc([r.kind === "reel" ? "" : r.traffic, proof].filter(Boolean).join(" · "))}</p>
        <span class="lk">${r.url && r.kind !== "reel" ? `<a href="${NK.safeUrl(r.url)}" target="_blank" rel="noopener">${SEE[r.kind]} ↗</a>` : ""}${r.story ? `<a href="${NK.safeUrl(r.story.url)}" target="_blank" rel="noopener">${esc(r.story.source)} ↗</a>` : ""}</span></div></li>`;
  }
  function show(k) {
    tab = k;
    document.querySelectorAll("#soTabs button").forEach((b) => {
      const on = b.dataset.k === k;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    $("#social").innerHTML = (k === "all" ? [...rows].sort((a, b) => b.heat - a.heat).slice(0, 16) : rows.filter((r) => r.kind === k)).map(row).join("");
  }
  async function load() {
    let d = null;
    try { d = await api("/api/trends/social", { timeout: 90000 }); } catch (_) {}
    rows = (d && d.rows) || [];
    if (!rows.length) {
      $("#updated").textContent = "Not available right now";
      $("#social").innerHTML = '<li><p class="tnote">We couldn\'t check the trends just now. <button type="button" class="again" id="again">Try again</button></p></li>';
      $("#again").onclick = () => { $("#social").innerHTML = '<li><p class="tload">Checking what\'s trending…</p></li>'; load(); };
      return;
    }
    const mins = Math.max(0, Math.round((Date.now() / 1000 - d.updated) / 60));
    $("#updated").textContent = `${d.checked.toLocaleString("en-IN")} items checked ${mins < 1 ? "just now" : `${mins} min ago`}`;
    $("#boardNote").hidden = d.judged;
    if (!d.judged) $("#boardNote").textContent = "Our writers are away, so only trends confirmed in more than one place are shown, without our explanations.";
    const have = TABS.filter(([k]) => k === "all" || rows.some((r) => r.kind === k));
    $("#soTabs").innerHTML = have.map(([k, n]) => `<button type="button" role="tab" data-k="${k}">${n}</button>`).join("");
    show(have.some(([k]) => k === tab) ? tab : "all");
  }
  $("#soTabs").onclick = (e) => { const b = e.target.closest("button"); if (b) show(b.dataset.k); };
  $("#soTabs").addEventListener("keydown", (e) => {
    if (!/Arrow(Left|Right)/.test(e.key)) return;
    const all = [...document.querySelectorAll("#soTabs button")];
    if (!all.length) return;
    const i = all.findIndex((b) => b.dataset.k === tab);
    const next = all[(i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length];
    show(next.dataset.k);
    next.focus();
  });

  async function fill(b) {
    if (!b) return;
    try { const f = await api(`/api/brands/${encodeURIComponent(b.id)}/brief`); $("#rBrand").value = f.brand || ""; $("#rProduct").value = f.product || ""; $("#rAudience").value = f.audience || ""; $("#rideOut").innerHTML = ""; } catch (_) {}
  }
  BM.onBrand(fill); fill(BM.brand());

  $("#rideForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#rGo"), out = $("#rideOut"), was = btn.textContent;
    btn.disabled = true; btn.textContent = "Finding trends…";
    out.innerHTML = '<p class="tload">Finding what fits and reading the stories behind it… (up to a minute)</p>';
    const b = { brand: $("#rBrand").value.trim(), product: $("#rProduct").value.trim(), audience: $("#rAudience").value.trim() };
    try {
      const res = await api("/api/trends/for", { method: "POST", body: JSON.stringify(b), timeout: 150000 });
      NKT.cards(out, res, { pickable: true, onPick: (t) => {
        try { sessionStorage.setItem("nk_trend", JSON.stringify(t)); } catch (_) {}
        const go = out.querySelector(".ride-go") || out.appendChild(Object.assign(document.createElement("a"), { className: "ride-go" }));
        const cur = BM.brand();
        go.href = cur && cur.brand.toLowerCase() === b.brand.toLowerCase() ? `studio.html?brand=${encodeURIComponent(cur.id)}` : "studio.html";
        go.textContent = t ? `Make a campaign with “${t.term}” →` : "";
      } });
    } catch (_) { out.innerHTML = '<p class="tnote">We couldn\'t check just now. Please try again in a moment.</p>'; }
    finally { btn.disabled = false; btn.textContent = was; }
  });

  load();
  setInterval(load, 15 * 60000);
})();
