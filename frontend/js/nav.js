/* One menu everywhere. Public pages show the site; work pages show the five places work happens, the brand being worked
   on (remembered across pages), and a thumb bar on phones. Also the shared dialog and toast. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const page = location.pathname.split("/").pop() || "index.html";
  const isPublic = document.body.dataset.site === "public";
  const ic = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const APP = [
    ["hq.html", "Brand HQ", ic('<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>')],
    ["studio.html", "Create", ic('<path d="M12 5v14M5 12h14"/>')],
    ["calendar.html", "Calendar", ic('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>')],
    ["trends.html", "Trends", ic('<path d="M4 16l5-5 4 4 7-8M15 7h5v5"/>')],
    ["team.html", "Team", ic('<circle cx="9" cy="9" r="3.4"/><path d="M3 20c0-3.6 2.6-5.6 6-5.6s6 2 6 5.6M16 6.2a3 3 0 0 1 0 5.7M17.6 14.8c2.1.6 3.4 2.4 3.4 5.2"/>')],
  ];

  /* ---------- the brand being worked on ---------- */
  const brand = () => { try { return JSON.parse(localStorage.getItem("bm_brand") || "null"); } catch (_) { return null; } };
  const listeners = [];
  function setBrand(b, quiet) {
    try { b ? localStorage.setItem("bm_brand", JSON.stringify({ id: b.id, brand: b.brand, logo: b.logo || "" })) : localStorage.removeItem("bm_brand"); if (b) localStorage.setItem("bm_hq_last", b.id); } catch (_) {}
    drawPill(); links();
    if (!quiet) listeners.forEach((f) => f(brand()));
  }
  const hrefOf = (p) => (p === "studio.html" && brand() ? `studio.html?brand=${encodeURIComponent(brand().id)}` : p);
  function links() { document.querySelectorAll("[data-app]").forEach((a) => { a.href = hrefOf(a.dataset.app); }); }

  /* ---------- toast and dialogs ---------- */
  function toast(msg, ms = 2800, act) {
    let t = $("#bmToast");
    if (!t) { t = document.createElement("div"); t.id = "bmToast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.innerHTML = `<span>${esc(msg)}</span>${act ? `<button type="button">${esc(act.label)}</button>` : ""}`;
    if (act) t.querySelector("button").onclick = () => { t.classList.remove("on"); act.run(); };
    t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), act ? Math.max(ms, 6000) : ms);
  }
  function ask(title, text, yes, { no = "Cancel", danger = true } = {}) {
    return new Promise((done) => {
      const back = document.activeElement, d = document.createElement("div");
      d.className = "bm-ask";
      d.innerHTML = `<div role="alertdialog" aria-modal="true" aria-labelledby="bmAskT"><h2 id="bmAskT">${esc(title)}</h2><p>${esc(text)}</p><div><button type="button" data-n>${esc(no)}</button><button type="button" data-y class="${danger ? "danger" : "main"}">${esc(yes)}</button></div></div>`;
      const end = (v) => { document.removeEventListener("keydown", key, true); d.remove(); back && back.focus && back.focus(); done(v); };
      const key = (e) => {
        if (e.key === "Escape") { e.stopPropagation(); end(false); }
        if (e.key === "Tab") { e.preventDefault(); const bs = [...d.querySelectorAll("button")]; bs[(bs.indexOf(document.activeElement) + 1) % bs.length].focus(); }
      };
      d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-n]")) end(false); if (e.target.closest("[data-y]")) end(true); });
      document.addEventListener("keydown", key, true);
      document.body.appendChild(d); d.querySelector("[data-n]").focus();
    });
  }

  /* ---------- brand switcher ---------- */
  let pill = null, pop = null;
  function drawPill() {
    if (!pill) return;
    const b = brand();
    pill.innerHTML = `<i>${b && b.logo ? `<img src="${esc(b.logo)}" alt="">` : esc((b ? b.brand : "∗").trim()[0].toUpperCase())}</i><span>${b ? esc(b.brand) : "All brands"}</span>${ic('<path d="M7 10l5 5 5-5"/>')}`;
    pill.setAttribute("aria-label", b ? `Working on ${b.brand}. Switch brand` : "Choose a brand");
  }
  async function openPop() {
    if (pop) return closePop();
    pop = document.createElement("div"); pop.className = "bm-pop"; pop.innerHTML = `<p>Loading your brands…</p>`;
    document.body.appendChild(pop); pill.setAttribute("aria-expanded", "true");
    let list = [];
    try { list = await (await fetch("/api/brands")).json(); } catch (_) {}
    if (!pop) return;
    const b = brand();
    pop.innerHTML = `<b>Working on</b><div class="l">${(Array.isArray(list) ? list : []).map((x) => `<button type="button" data-b="${esc(x.id)}" ${b && b.id === x.id ? 'aria-current="true"' : ""}><i>${x.logo ? `<img src="${esc(x.logo)}" alt="">` : esc(x.brand.trim()[0].toUpperCase())}</i><span>${esc(x.brand)}<small>${x.campaigns} campaign${x.campaigns === 1 ? "" : "s"}</small></span></button>`).join("") || "<p>No brands yet.</p>"}</div>
      <button type="button" data-all>All brands</button><a href="studio.html?new=1">+ New brand</a>`;
    pop.onclick = (e) => {
      const x = e.target.closest("[data-b]");
      if (x) { setBrand(list.find((y) => y.id === x.dataset.b)); closePop(); }
      if (e.target.closest("[data-all]")) { setBrand(null); closePop(); }
    };
    (pop.querySelector("[aria-current]") || pop.querySelector("button")).focus();
  }
  function closePop() { if (!pop) return; pop.remove(); pop = null; pill.setAttribute("aria-expanded", "false"); pill.focus(); }
  document.addEventListener("click", (e) => { if (pop && !pop.contains(e.target) && !pill.contains(e.target)) closePop(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pop) closePop(); });

  /* ---------- build ---------- */
  if (!isPublic && document.body.dataset.site !== "bare") {
    const nav = $(".nav-links");
    if (nav) nav.innerHTML = APP.map(([h, t]) => `<a data-app="${h}" href="${h}" ${h === page ? 'aria-current="page"' : ""}>${t}</a>`).join("");
    const head = $("header.nav");
    if (head) {
      head.classList.add("app");
      pill = document.createElement("button"); pill.type = "button"; pill.className = "bm-pill"; pill.setAttribute("aria-haspopup", "true"); pill.setAttribute("aria-expanded", "false");
      pill.onclick = openPop;
      const right = head.querySelector(".nav-right") || head.appendChild(Object.assign(document.createElement("div"), { className: "nav-right" }));
      const who = $("#who"); if (who) right.appendChild(who);
      right.prepend(pill);
      drawPill();
    }
    const bar = document.createElement("nav");
    bar.className = "bm-bar"; bar.setAttribute("aria-label", "Main");
    bar.innerHTML = APP.map(([h, t, i]) => `<a data-app="${h}" href="${h}" ${h === page ? 'aria-current="page"' : ""}>${i}<span>${t}</span></a>`).join("");
    document.body.appendChild(bar); document.body.classList.add("has-bar");
    links();
  }
  if (isPublic) {
    const b = $("#menuBtn"), m = $("#menu");
    if (b && m) {
      const set = (v) => { m.hidden = !v; b.setAttribute("aria-expanded", v); document.body.classList.toggle("menu-on", v); };
      b.onclick = () => set(m.hidden);
      m.addEventListener("click", (e) => { if (e.target.closest("a") || e.target === m) set(false); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !m.hidden) { set(false); b.focus(); } });
    }
  }

  window.BM = { brand, setBrand, onBrand: (f) => listeners.push(f), toast, ask, esc };
})();
